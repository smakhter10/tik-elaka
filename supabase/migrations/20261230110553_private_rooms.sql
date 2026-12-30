-- Phase 9D. Private invitations, serialized lobby mutations and atomic match creation.
begin;

drop policy private_rooms_select_open_or_own on public.private_rooms;
revoke select on public.private_rooms from authenticated;

alter table public.private_rooms
  add column id uuid not null unique default gen_random_uuid(),
  add column topic_id uuid not null unique default gen_random_uuid(),
  add column revision integer not null default 0,
  add column guest_id uuid references auth.users(id) on delete set null,
  add column host_side text not null default 'GUARDIAN' check (host_side in ('GUARDIAN', 'SHADOW')),
  add column host_deck uuid, add column guest_deck uuid,
  add column host_deck_revision integer, add column guest_deck_revision integer,
  add column host_ready boolean not null default false, add column guest_ready boolean not null default false,
  add constraint distinct_room_players check (host_id is distinct from guest_id);

create index private_rooms_guest_idx on public.private_rooms(guest_id) where status = 'OPEN';

-- Serialize trusted match creation, including the legacy service-only endpoint.
create function public.enforce_online_match_capacity() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(195314518, 9);
  if exists (select 1 from public.match_players seat join public.matches m on m.id = seat.match_id
    where seat.player_id = new.player_id and seat.match_id <> new.match_id
      and m.status in ('WAITING_FOR_PLAYERS', 'PLANNING', 'RESOLVING', 'PRESENTATION')) then
    raise exception 'Player already has an active match' using errcode = '23514';
  end if;
  if (select count(*) from public.matches where status in ('WAITING_FOR_PLAYERS', 'PLANNING', 'RESOLVING', 'PRESENTATION')) >
     (select max_active_matches from public.online_settings where id = 1) then
    raise exception 'Online matches are at capacity' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_online_match_capacity() from public, anon, authenticated;
create trigger enforce_online_match_capacity before insert on public.match_players
  for each row execute function public.enforce_online_match_capacity();

create table public.private_room_limits (
  player_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('create', 'join')),
  window_start timestamptz not null,
  attempts integer not null,
  primary key (player_id, action)
);
alter table public.private_room_limits enable row level security;
revoke all on public.private_room_limits from public, anon, authenticated;
grant select, insert, update on public.private_room_limits to service_role;

create function public.can_receive_private_room(p_topic text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.private_rooms r
    where 'room:' || r.topic_id::text = p_topic
      and (select auth.uid()) in (r.host_id, r.guest_id)
      and r.status = 'OPEN' and r.expires_at > statement_timestamp()
  );
$$;
revoke all on function public.can_receive_private_room(text) from public, anon, authenticated;
grant execute on function public.can_receive_private_room(text) to authenticated;

create policy private_room_broadcast_receive on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and public.can_receive_private_room(realtime.topic()));

create function public.signal_private_room() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'room_sync', 'room:' || old.topic_id::text, true);
  return new;
end;
$$;
revoke all on function public.signal_private_room() from public, anon, authenticated;
create trigger signal_private_room after update on public.private_rooms
  for each row when (old.revision is distinct from new.revision) execute function public.signal_private_room();

create function public.private_room_view(p_room public.private_rooms, p_actor uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', p_room.id, 'topicId', p_room.topic_id, 'code', p_room.code,
    'revision', p_room.revision, 'expiresAt', p_room.expires_at, 'hostId', p_room.host_id,
    'matchId', p_room.match_id,
    'status', case
      when p_room.status = 'MATCHED' then 'IN_MATCH'
      when p_room.status <> 'OPEN' then p_room.status
      when p_room.expires_at <= statement_timestamp() then 'EXPIRED'
      when p_room.guest_id is null then 'WAITING'
      when p_room.host_ready and p_room.guest_ready then 'READY'
      else 'PREPARING' end,
    'players', (select coalesce(jsonb_agg(jsonb_build_object(
      'userId', profile.user_id, 'username', profile.username, 'displayName', profile.display_name,
      'avatarAssetId', profile.avatar_asset_id, 'faction', seat.side,
      'deckId', case when profile.user_id = p_actor then seat.deck_id else null end,
      'deckRevision', case when profile.user_id = p_actor then seat.deck_revision else null end,
      'deckName', case when seat.deck_id in ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002')
        then 'The Awakening Starter' else deck.name end,
      'ready', seat.ready
    ) order by seat.idx), '[]'::jsonb)
    from (values
      (0, p_room.host_id, p_room.host_side, p_room.host_deck, p_room.host_ready, p_room.host_deck_revision),
      (1, p_room.guest_id, case p_room.host_side when 'GUARDIAN' then 'SHADOW' else 'GUARDIAN' end,
        p_room.guest_deck, p_room.guest_ready, p_room.guest_deck_revision)
    ) seat(idx, player_id, side, deck_id, ready, deck_revision)
    join public.profiles profile on profile.user_id = seat.player_id
    left join public.player_decks deck on deck.id = seat.deck_id and deck.owner_id = seat.player_id)
  );
$$;
revoke all on function public.private_room_view(public.private_rooms, uuid) from public, anon, authenticated;
grant execute on function public.private_room_view(public.private_rooms, uuid) to service_role;

create function public.private_room_api(
  p_actor uuid, p_action text, p_room_id uuid default null, p_code text default null,
  p_side text default null, p_deck uuid default null, p_deck_revision integer default null,
  p_ready boolean default null
) returns jsonb language plpgsql set search_path = '' as $$
declare
  room public.private_rooms;
  settings public.online_settings;
  active_match uuid;
  actor_is_host boolean;
  selected_side text;
  selected_deck uuid;
  attempts integer;
  current_time_utc timestamptz := statement_timestamp();
begin
  select * into settings from public.online_settings where id = 1;
  if not coalesce(settings.online_enabled, false) then return jsonb_build_object('error', 'ONLINE_DISABLED'); end if;
  if not exists (select 1 from public.profiles p where p.user_id = p_actor and p.onboarding_completed_at is not null) then
    return jsonb_build_object('error', 'PROFILE_REQUIRED');
  end if;

  -- Acquire this before any room lock. Start takes the same lock, so membership
  -- changes and active match checks serialize across simultaneous requests.
  if p_action not in ('resume', 'get', 'start') then
    perform pg_advisory_xact_lock(195314518, 9);
  end if;

  if p_action in ('resume', 'create', 'join') then
    select m.id into active_match from public.matches m join public.match_players mp on mp.match_id = m.id
    where mp.player_id = p_actor and m.status in ('WAITING_FOR_PLAYERS','PLANNING','RESOLVING','PRESENTATION')
    order by m.created_at desc limit 1;
    if found then return jsonb_build_object('matchId', active_match); end if;
  end if;
  if not settings.private_rooms_enabled then return jsonb_build_object('error', 'ONLINE_DISABLED'); end if;
  if p_action in ('resume', 'create', 'join') then
    select * into room from public.private_rooms r
    where r.status = 'OPEN' and r.expires_at > current_time_utc and p_actor in (r.host_id, r.guest_id)
    order by r.created_at desc limit 1;
    if found then
      if p_action = 'join' and p_code <> room.code then return jsonb_build_object('error', 'ALREADY_IN_ROOM'); end if;
      return jsonb_build_object('room', public.private_room_view(room, p_actor));
    end if;
    if p_action = 'resume' then return '{}'::jsonb; end if;

    insert into public.private_room_limits as limits (player_id, action, window_start, attempts)
    values (p_actor, p_action, current_time_utc, 1)
    on conflict (player_id, action) do update set
      window_start = case when limits.window_start <= current_time_utc - interval '1 minute'
        then current_time_utc else limits.window_start end,
      attempts = case when limits.window_start <= current_time_utc - interval '1 minute'
        then 1 else least(limits.attempts + 1, 100) end
    returning limits.attempts into attempts;
    if attempts > (case when p_action = 'create' then 5 else 12 end) then
      return jsonb_build_object('error', 'RATE_LIMITED');
    end if;

    if p_action = 'create' then
      insert into public.private_rooms(code, host_id, expires_at)
      values (p_code, p_actor, current_time_utc + make_interval(mins => settings.room_ttl_minutes))
      on conflict (code) do nothing returning * into room;
      if not found then return jsonb_build_object('error', 'CODE_COLLISION'); end if;
      return jsonb_build_object('room', public.private_room_view(room, p_actor));
    end if;

    select * into room from public.private_rooms r where r.code = p_code for update;
    if not found or room.status <> 'OPEN' or room.expires_at <= current_time_utc then
      return jsonb_build_object('error', 'INVALID_CODE');
    end if;
    if room.guest_id is not null then return jsonb_build_object('error', 'ROOM_FULL'); end if;
    update public.private_rooms set guest_id = p_actor, guest_deck = null, guest_deck_revision = null,
      guest_ready = false, host_ready = false, revision = revision + 1
    where id = room.id returning * into room;
    return jsonb_build_object('room', public.private_room_view(room, p_actor));
  end if;

  select * into room from public.private_rooms r where r.id = p_room_id and p_actor in (r.host_id, r.guest_id) for update;
  if not found then return jsonb_build_object('error', 'ROOM_NOT_FOUND'); end if;
  if p_action = 'get' or (p_action = 'start' and room.status = 'MATCHED' and p_actor = room.host_id) then
    return jsonb_build_object('room', public.private_room_view(room, p_actor));
  end if;
  if room.status <> 'OPEN' or room.expires_at <= current_time_utc then
    return jsonb_build_object('error', 'ROOM_CLOSED');
  end if;
  actor_is_host := room.host_id = p_actor;
  selected_side := case when actor_is_host then room.host_side
    when room.host_side = 'GUARDIAN' then 'SHADOW' else 'GUARDIAN' end;

  case p_action
    when 'start' then
      if not actor_is_host then return jsonb_build_object('error', 'HOST_ONLY'); end if;
      if room.guest_id is null or not (room.host_ready and room.guest_ready) then
        return jsonb_build_object('error', 'NOT_READY');
      end if;
      return jsonb_build_object('room', public.private_room_view(room, p_actor),
        'hostDeck', room.host_deck, 'guestDeck', room.guest_deck,
        'hostDeckRevision', room.host_deck_revision, 'guestDeckRevision', room.guest_deck_revision);
    when 'leave' then
      if actor_is_host then
        update public.private_rooms set status = 'CLOSED', host_ready = false, guest_ready = false,
          host_deck = null, guest_deck = null, revision = revision + 1 where id = room.id;
      else
        update public.private_rooms set guest_id = null, topic_id = gen_random_uuid(),
          guest_deck = null, guest_deck_revision = null, host_ready = false, guest_ready = false,
          revision = revision + 1 where id = room.id;
      end if;
      return '{}'::jsonb;
    when 'faction' then
      if p_side not in ('GUARDIAN', 'SHADOW') then return jsonb_build_object('error', 'INVALID_REQUEST'); end if;
      if p_side <> selected_side then
        if room.host_ready or room.guest_ready then return jsonb_build_object('error', 'UNREADY_TO_SWAP'); end if;
        update public.private_rooms set host_side = case host_side when 'GUARDIAN' then 'SHADOW' else 'GUARDIAN' end,
          host_deck = null, guest_deck = null, host_deck_revision = null, guest_deck_revision = null,
          host_ready = false, guest_ready = false, revision = revision + 1 where id = room.id returning * into room;
      end if;
    when 'deck' then
      if p_side is distinct from selected_side then return jsonb_build_object('error', 'ROOM_CHANGED'); end if;
      if p_deck is distinct from (case selected_side when 'GUARDIAN' then '00000000-0000-4000-8000-000000000001'::uuid
          else '00000000-0000-4000-8000-000000000002'::uuid end)
        and not exists (select 1 from public.player_decks d where d.id = p_deck
          and d.owner_id = p_actor and d.faction = selected_side and d.revision = p_deck_revision) then
        return jsonb_build_object('error', 'INVALID_DECK');
      end if;
      if actor_is_host then
        update public.private_rooms set host_deck = p_deck, host_deck_revision = p_deck_revision,
          host_ready = false, revision = revision + 1 where id = room.id returning * into room;
      else
        update public.private_rooms set guest_deck = p_deck, guest_deck_revision = p_deck_revision,
          guest_ready = false, revision = revision + 1 where id = room.id returning * into room;
      end if;
    when 'ready' then
      selected_deck := case when actor_is_host then room.host_deck else room.guest_deck end;
      if p_ready and (selected_deck is null or room.guest_id is null) then
        return jsonb_build_object('error', 'SELECT_DECK');
      end if;
      if actor_is_host then
        update public.private_rooms set host_ready = p_ready, revision = revision + 1
          where id = room.id and host_ready is distinct from p_ready returning * into room;
      else
        update public.private_rooms set guest_ready = p_ready, revision = revision + 1
          where id = room.id and guest_ready is distinct from p_ready returning * into room;
      end if;
      if not found then select * into room from public.private_rooms where id = p_room_id; end if;
    else
      return jsonb_build_object('error', 'INVALID_REQUEST');
  end case;
  return jsonb_build_object('room', public.private_room_view(room, p_actor));
end;
$$;
revoke all on function public.private_room_api(uuid,text,uuid,text,text,uuid,integer,boolean) from public, anon, authenticated;
grant execute on function public.private_room_api(uuid,text,uuid,text,text,uuid,integer,boolean) to service_role;

create function public.start_private_room(
  p_room_id uuid, p_actor uuid, p_revision integer, p_rules_version text, p_content_version text,
  p_guardian_id uuid, p_shadow_id uuid, p_guardian_deck jsonb, p_shadow_deck jsonb,
  p_state jsonb, p_events jsonb
) returns jsonb language plpgsql set search_path = '' as $$
declare
  room public.private_rooms;
  settings public.online_settings;
  host_snapshot jsonb;
  guest_snapshot jsonb;
  result jsonb;
begin
  perform pg_advisory_xact_lock(195314518, 9);
  select * into room from public.private_rooms where id = p_room_id for update;
  if not found or room.host_id <> p_actor then return jsonb_build_object('error', 'HOST_ONLY'); end if;
  if room.status = 'MATCHED' then return jsonb_build_object('status', 'EXISTS'); end if;
  if room.status <> 'OPEN' or room.expires_at <= statement_timestamp() then
    return jsonb_build_object('error', 'ROOM_CLOSED');
  end if;
  if room.revision <> p_revision or room.guest_id is null or not (room.host_ready and room.guest_ready) then
    return jsonb_build_object('error', 'ROOM_CHANGED');
  end if;
  select * into settings from public.online_settings where id = 1;
  if not coalesce(settings.online_enabled and settings.private_rooms_enabled, false) then
    return jsonb_build_object('error', 'ONLINE_DISABLED');
  end if;
  if exists (select 1 from public.match_players mp join public.matches m on m.id = mp.match_id
    where mp.player_id in (room.host_id, room.guest_id)
      and m.status in ('WAITING_FOR_PLAYERS','PLANNING','RESOLVING','PRESENTATION')) then
    return jsonb_build_object('error', 'ACTIVE_MATCH');
  end if;
  if (select count(*) from public.matches where status in ('WAITING_FOR_PLAYERS','PLANNING','RESOLVING','PRESENTATION'))
      >= settings.max_active_matches then
    return jsonb_build_object('error', 'BUSY');
  end if;

  if (case room.host_side when 'GUARDIAN' then p_guardian_id else p_shadow_id end) is distinct from room.host_id
    or (case room.host_side when 'GUARDIAN' then p_shadow_id else p_guardian_id end) is distinct from room.guest_id then
    return jsonb_build_object('error', 'ROOM_CHANGED');
  end if;
  host_snapshot := case room.host_side when 'GUARDIAN' then p_guardian_deck else p_shadow_deck end;
  guest_snapshot := case room.host_side when 'GUARDIAN' then p_shadow_deck else p_guardian_deck end;
  if (host_snapshot->>'deckId')::uuid is distinct from room.host_deck
    or (guest_snapshot->>'deckId')::uuid is distinct from room.guest_deck then
    return jsonb_build_object('error', 'ROOM_CHANGED');
  end if;
  -- Lock selected deck rows in a fixed order and verify the revision and all card
  -- IDs used to initialize the state. The snapshot is then independent of cloud saves.
  perform 1 from public.player_decks where id in (room.host_deck, room.guest_deck) order by id for share;
  if exists (
    select 1 from (values (room.host_id, room.host_deck, room.host_deck_revision, host_snapshot),
      (room.guest_id, room.guest_deck, room.guest_deck_revision, guest_snapshot)) v(player, deck, revision, snap)
    where v.deck not in ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002')
      and not exists (select 1 from public.player_decks d where d.id = v.deck and d.owner_id = v.player
        and d.revision = v.revision and d.name = v.snap->>'name' and d.faction = v.snap->>'faction'
        and to_jsonb(d.card_ids) = v.snap->'cardIds')
  ) then
    return jsonb_build_object('error', 'DECK_CHANGED');
  end if;

  result := public.create_authoritative_match(p_room_id, p_rules_version, p_content_version, 'PRIVATE',
    p_guardian_id, p_shadow_id, p_guardian_deck, p_shadow_deck, p_state, p_events, null);
  if result->>'status' <> 'CREATED' then return jsonb_build_object('error', 'ROOM_CHANGED'); end if;
  update public.private_rooms set status = 'MATCHED', match_id = p_room_id,
    revision = revision + 1 where id = p_room_id;
  return result;
end;
$$;
revoke all on function public.start_private_room(uuid,uuid,integer,text,text,uuid,uuid,jsonb,jsonb,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.start_private_room(uuid,uuid,integer,text,text,uuid,uuid,jsonb,jsonb,jsonb,jsonb) to service_role;

-- The first presentation acknowledgement advances a room match. Each client gates input locally.
create or replace function public.ack_match_presentation(
  p_match_id uuid,
  p_player_id uuid,
  p_revision integer,
  p_command_id uuid,
  p_planning_deadline timestamptz,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
  v_existing public.match_presentation_acks;
  v_ack_count integer := 0;
  v_new_revision integer;
  v_result jsonb;
  v_winner text;
  v_reason text;
  v_winner_player uuid := null;
  v_next_turn smallint;
begin
  select * into v_match from public.matches m where m.id = p_match_id for update;
  if not found then
    return jsonb_build_object('status', 'MATCH_NOT_FOUND');
  end if;
  if not exists (
    select 1 from public.match_players mp
     where mp.match_id = p_match_id and mp.player_id = p_player_id
  ) then
    return jsonb_build_object('status', 'NOT_A_PARTICIPANT');
  end if;

  select * into v_existing
    from public.match_presentation_acks a
   where a.match_id = p_match_id and a.player_id = p_player_id and a.revision = p_revision;
  if found then
    if v_existing.command_id <> p_command_id then
      return jsonb_build_object('status', 'COMMAND_ID_CONFLICT');
    end if;
    if v_match.status = 'PRESENTATION' and v_match.state_revision = p_revision then
      return jsonb_build_object(
        'status', 'WAITING', 'duplicate', true, 'stateRevision', v_match.state_revision,
        'acknowledgedRevision', p_revision
      );
    elsif v_match.status = 'PLANNING' then
      return jsonb_build_object(
        'status', 'PLANNING', 'duplicate', true, 'stateRevision', v_match.state_revision,
        'currentTurn', v_match.current_turn, 'planningDeadline', v_match.planning_deadline
      );
    elsif v_match.status = 'COMPLETED' then
      return jsonb_build_object(
        'status', 'COMPLETED', 'duplicate', true, 'stateRevision', v_match.state_revision,
        'currentTurn', v_match.current_turn, 'completedAt', v_match.completed_at,
        'winnerSide', v_match.winner_side, 'winnerPlayerId', v_match.winner_player_id,
        'resultReason', v_match.result_reason
      );
    else
      return jsonb_build_object(
        'status', 'MATCH_NOT_PRESENTING', 'stateRevision', v_match.state_revision
      );
    end if;
  end if;

  if exists (
    select 1 from public.match_presentation_acks a where a.command_id = p_command_id
  ) then
    return jsonb_build_object('status', 'COMMAND_ID_CONFLICT');
  end if;
  if v_match.status <> 'PRESENTATION' then
    return jsonb_build_object(
      'status', 'MATCH_NOT_PRESENTING', 'stateRevision', v_match.state_revision
    );
  end if;
  if v_match.state_revision <> p_revision then
    return jsonb_build_object(
      'status', 'REVISION_CONFLICT', 'stateRevision', v_match.state_revision
    );
  end if;

  begin
    insert into public.match_presentation_acks (match_id, player_id, revision, command_id, acked_at)
    values (p_match_id, p_player_id, p_revision, p_command_id, p_now);
  exception when unique_violation then
    return jsonb_build_object('status', 'COMMAND_ID_CONFLICT');
  end;

  update public.match_players mp
     set acknowledged_revision = greatest(mp.acknowledged_revision, p_revision),
         last_seen_at = p_now
   where mp.match_id = p_match_id and mp.player_id = p_player_id;

  select count(*) into v_ack_count
    from public.match_presentation_acks a
   where a.match_id = p_match_id and a.revision = p_revision;
  if v_ack_count < 2 and not exists (select 1 from public.private_rooms where match_id = p_match_id) then
    return jsonb_build_object(
      'status', 'WAITING', 'duplicate', false, 'stateRevision', v_match.state_revision,
      'acknowledgedRevision', p_revision
    );
  end if;

  v_new_revision := v_match.state_revision + 1;
  v_result := v_match.result;
  if v_result is not null and v_result <> 'null'::jsonb then
    v_winner := v_result->>'winner';
    v_reason := v_result->>'reason';
    if v_winner in ('GUARDIAN', 'SHADOW') then
      select mp.player_id into v_winner_player
        from public.match_players mp
       where mp.match_id = p_match_id and mp.faction = v_winner
       limit 1;
    end if;
    update public.matches m
       set status = 'COMPLETED',
           state_revision = v_new_revision,
           completed_at = p_now,
           winner_side = v_winner,
           winner_player_id = v_winner_player,
           result_reason = v_reason,
           planning_deadline = null,
           presentation_deadline = null
     where m.id = p_match_id;
    update public.match_players mp
       set participation_status = 'COMPLETED'
     where mp.match_id = p_match_id;
    return jsonb_build_object(
      'status', 'COMPLETED', 'duplicate', false, 'stateRevision', v_new_revision,
      'currentTurn', v_match.current_turn, 'completedAt', p_now,
      'winnerSide', v_winner, 'winnerPlayerId', v_winner_player, 'resultReason', v_reason
    );
  end if;

  select (mps.state->>'turn')::smallint into v_next_turn
    from public.match_private_state mps
   where mps.match_id = p_match_id;
  update public.matches m
     set status = 'PLANNING',
         state_revision = v_new_revision,
         current_turn = coalesce(v_next_turn, m.current_turn),
         planning_deadline = case when exists (select 1 from public.private_rooms where match_id = p_match_id) then null else p_planning_deadline end,
         presentation_deadline = null
   where m.id = p_match_id;
  return jsonb_build_object(
    'status', 'PLANNING', 'duplicate', false, 'stateRevision', v_new_revision,
    'currentTurn', coalesce(v_next_turn, v_match.current_turn),
    'planningDeadline', case when exists (select 1 from public.private_rooms where match_id = p_match_id) then null else p_planning_deadline end
  );
end;
$$;

commit;

