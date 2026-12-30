begin;

alter table public.matches add column timed boolean not null default false;
alter table public.matches alter column timed set default true;
alter table public.matches add column inactivity_limit smallint not null default 2 check (inactivity_limit between 1 and 6);
alter table public.matches drop constraint matches_result_reason_check;
alter table public.matches add constraint matches_result_reason_check
  check (result_reason is null or result_reason in ('LANES','CONCESSION','TIMEOUT','ABANDONMENT'));
alter table public.match_players add column missed_turns smallint not null default 0 check (missed_turns >= 0);
alter table public.match_turn_submissions add column automatic_pass boolean not null default false;
alter table public.online_settings add column max_missed_turns smallint not null default 2 check (max_missed_turns between 1 and 6);
alter table public.online_settings add column max_queue_players integer not null default 100 check (max_queue_players between 0 and 500);
alter table public.online_settings alter column max_active_matches set default 25;
update public.online_settings set max_active_matches=25 where max_active_matches=200;

-- Queue tickets double as stable match IDs. Starter IDs are server-owned virtual decks.
alter table public.matchmaking_queue drop constraint matchmaking_queue_deck_id_fkey;
alter table public.matchmaking_queue add column ticket uuid not null default gen_random_uuid() unique;
alter table public.matchmaking_queue add column deck_revision integer;
revoke all on public.matchmaking_queue from anon, authenticated;
grant select, insert, update, delete on public.matchmaking_queue to service_role;

create function public.can_receive_queue(p_topic text)
returns boolean language sql stable set search_path='' as $$
  select p_topic = 'queue:' || (select auth.uid())::text
$$;
revoke all on function public.can_receive_queue(text) from public, anon;
grant execute on function public.can_receive_queue(text) to authenticated;
create policy matchmaking_broadcast_receive on realtime.messages for select to authenticated
  using (realtime.messages.extension='broadcast' and public.can_receive_queue(realtime.topic()));

create function public.queue_deck_current(p_queue public.matchmaking_queue)
returns boolean language sql stable set search_path='' as $$
  select case when p_queue.preferred_faction='GUARDIAN' then
    p_queue.deck_id='00000000-0000-4000-8000-000000000001'
  else p_queue.deck_id='00000000-0000-4000-8000-000000000002' end
  or exists (select 1 from public.player_decks d where d.id=p_queue.deck_id and d.owner_id=p_queue.player_id
    and d.faction=p_queue.preferred_faction and d.revision=p_queue.deck_revision)
$$;

create function public.first_queue_seats(p_at timestamptz)
returns setof public.matchmaking_queue language sql stable set search_path='' as $$
  select distinct on (q.preferred_faction) q.*
  from public.matchmaking_queue q
  where q.expires_at>p_at and public.queue_deck_current(q)
  order by q.preferred_faction, q.queued_at, q.player_id
$$;
revoke all on function public.queue_deck_current(public.matchmaking_queue), public.first_queue_seats(timestamptz)
  from public,anon,authenticated;
grant execute on function public.queue_deck_current(public.matchmaking_queue), public.first_queue_seats(timestamptz)
  to service_role;

create function public.casual_queue(p_actor uuid,p_action text,p_side text default null,p_deck uuid default null,
  p_deck_revision integer default null)
returns jsonb language plpgsql set search_path='' as $$
declare
  mine public.matchmaking_queue;
  g public.matchmaking_queue;
  s public.matchmaking_queue;
  settings public.online_settings;
  active uuid;
  at_time timestamptz;
begin
  if p_actor is null or p_action not in ('join','status','renew','cancel') then
    return jsonb_build_object('error','INVALID_REQUEST');
  end if;
  perform pg_advisory_xact_lock(195314518,9);
  at_time := clock_timestamp();
  select m.id into active from public.matches m join public.match_players mp on mp.match_id=m.id
    where mp.player_id=p_actor and m.status in ('WAITING_FOR_PLAYERS','PLANNING','RESOLVING','PRESENTATION')
    limit 1;
  if active is not null then return jsonb_build_object('matchId',active); end if;
  if p_action='cancel' then
    delete from public.matchmaking_queue where player_id=p_actor;
    return '{}'::jsonb;
  end if;

  select * into settings from public.online_settings where id=1;
  if not coalesce(settings.online_enabled and settings.matchmaking_enabled,false) then
    return jsonb_build_object('error','ONLINE_DISABLED');
  end if;
  if not exists(select 1 from public.profiles where user_id=p_actor and onboarding_completed_at is not null) then
    return jsonb_build_object('error','PROFILE_REQUIRED');
  end if;
  if exists(select 1 from public.private_rooms where p_actor in (host_id,guest_id)
      and status='OPEN' and expires_at>at_time) then
    return jsonb_build_object('error','ALREADY_IN_ROOM');
  end if;
  delete from public.matchmaking_queue where player_id=p_actor and expires_at<=at_time;
  select * into mine from public.matchmaking_queue where player_id=p_actor;
  if p_action='join' then
    if (select count(*) from public.matches where status in ('WAITING_FOR_PLAYERS','PLANNING','RESOLVING','PRESENTATION'))
       >=settings.max_active_matches then return jsonb_build_object('error','BUSY'); end if;
    if mine.player_id is null and (select count(*) from public.matchmaking_queue where expires_at>at_time)
       >=settings.max_queue_players then return jsonb_build_object('error','BUSY'); end if;
    if mine.player_id is null or (mine.preferred_faction,mine.deck_id,mine.deck_revision)
          is distinct from (p_side,p_deck,p_deck_revision) then
      mine.player_id:=p_actor;
      mine.preferred_faction:=p_side;
      mine.deck_id:=p_deck;
      mine.deck_revision:=p_deck_revision;
      if p_side is null or p_deck is null or p_side not in ('GUARDIAN','SHADOW') or not public.queue_deck_current(mine) then
        return jsonb_build_object('error','INVALID_DECK');
      end if;
      insert into public.matchmaking_queue(player_id,preferred_faction,deck_id,deck_revision,queued_at,expires_at)
        values (p_actor,p_side,p_deck,p_deck_revision,at_time,at_time+make_interval(secs=>settings.queue_ttl_seconds))
        on conflict (player_id) do update set preferred_faction=excluded.preferred_faction, deck_id=excluded.deck_id,
        deck_revision=excluded.deck_revision, queued_at=excluded.queued_at,expires_at=excluded.expires_at,ticket=excluded.ticket
        returning * into mine;
    end if;
  elsif p_action='renew' and mine.player_id is not null
    and mine.expires_at <= at_time+make_interval(secs=>settings.queue_ttl_seconds/2+2) then
    update public.matchmaking_queue set expires_at=at_time+make_interval(secs=>settings.queue_ttl_seconds)
      where player_id=p_actor returning * into mine;
  end if;
  if mine.player_id is null then return '{}'::jsonb; end if;
  if not public.queue_deck_current(mine) then
    delete from public.matchmaking_queue where player_id=p_actor;
    return jsonb_build_object('error','DECK_CHANGED');
  end if;
  select * into g from public.first_queue_seats(at_time) where preferred_faction='GUARDIAN';
  select * into s from public.first_queue_seats(at_time) where preferred_faction='SHADOW';
  return jsonb_build_object('entry',jsonb_build_object('side',mine.preferred_faction,'deckId',mine.deck_id,
      'queuedAt',mine.queued_at,'expiresAt',mine.expires_at,'serverTime',at_time),
    'pair',case when g.player_id is not null and s.player_id is not null and p_actor in (g.player_id,s.player_id)
      then jsonb_build_object('matchId',g.ticket,'shadowTicket',s.ticket,
        'guardian',jsonb_build_object('playerId',g.player_id,'deckId',g.deck_id),
        'shadow',jsonb_build_object('playerId',s.player_id,'deckId',s.deck_id)) end);
end;
$$;
revoke all on function public.casual_queue(uuid,text,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.casual_queue(uuid,text,text,uuid,integer) to service_role;

create function public.start_casual_match(p_match_id uuid,p_shadow_ticket uuid,p_actor uuid,
  p_rules_version text,p_content_version text,p_guardian_id uuid,p_shadow_id uuid,
  p_guardian_deck jsonb,p_shadow_deck jsonb,p_state jsonb,p_events jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  g public.matchmaking_queue;
  s public.matchmaking_queue;
  settings public.online_settings;
  result jsonb;
  at_time timestamptz;
begin
  perform pg_advisory_xact_lock(195314518,9);
  at_time:=clock_timestamp();
  if exists(select 1 from public.matches where id=p_match_id) then return jsonb_build_object('status','EXISTS'); end if;
  select * into settings from public.online_settings where id=1;
  if not coalesce(settings.online_enabled and settings.matchmaking_enabled,false) then
    return jsonb_build_object('error','ONLINE_DISABLED');
  end if;
  if (select count(*) from public.matches where status in ('WAITING_FOR_PLAYERS','PLANNING','RESOLVING','PRESENTATION'))
     >=settings.max_active_matches then return jsonb_build_object('error','BUSY'); end if;
  select * into g from public.first_queue_seats(at_time) where preferred_faction='GUARDIAN';
  select * into s from public.first_queue_seats(at_time) where preferred_faction='SHADOW';
  if g.ticket is distinct from p_match_id or s.ticket is distinct from p_shadow_ticket
    or g.player_id is distinct from p_guardian_id or s.player_id is distinct from p_shadow_id
    or p_actor not in (g.player_id,s.player_id)
    or (p_guardian_deck->>'deckId')::uuid is distinct from g.deck_id
    or (p_shadow_deck->>'deckId')::uuid is distinct from s.deck_id then
    return jsonb_build_object('error','QUEUE_CHANGED');
  end if;
  if exists(select 1 from public.matches m join public.match_players mp on mp.match_id=m.id
    where mp.player_id in (g.player_id,s.player_id) and m.status in ('WAITING_FOR_PLAYERS','PLANNING','RESOLVING','PRESENTATION'))
    or exists(select 1 from public.private_rooms where status='OPEN' and expires_at>at_time
      and (host_id in (g.player_id,s.player_id) or guest_id in (g.player_id,s.player_id))) then
    return jsonb_build_object('error','QUEUE_CHANGED');
  end if;
  perform 1 from public.player_decks where id in(g.deck_id,s.deck_id) order by id for share;
  if exists(select 1 from (values (g.player_id,g.deck_id,g.deck_revision,p_guardian_deck),
        (s.player_id,s.deck_id,s.deck_revision,p_shadow_deck)) v(id,deck,revision,snap)
    where v.deck not in ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002')
      and not exists(select 1 from public.player_decks d where d.id=v.deck and d.owner_id=v.id and d.revision=v.revision
        and d.name=v.snap->>'name' and d.faction=v.snap->>'faction' and to_jsonb(d.card_ids)=v.snap->'cardIds')) then
    return jsonb_build_object('error','DECK_CHANGED');
  end if;
  result:=public.create_authoritative_match(p_match_id,p_rules_version,p_content_version,'MATCHMAKING',
    p_guardian_id,p_shadow_id,p_guardian_deck,p_shadow_deck,p_state,p_events,null);
  if result->>'status'='CREATED' then
    delete from public.matchmaking_queue where player_id in(g.player_id,s.player_id);
    perform realtime.send('{}'::jsonb,'queue_sync','queue:'||g.player_id::text,true);
    perform realtime.send('{}'::jsonb,'queue_sync','queue:'||s.player_id::text,true);
  end if;
  return result;
end;
$$;
revoke all on function public.start_casual_match(uuid,uuid,uuid,text,text,uuid,uuid,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.start_casual_match(uuid,uuid,uuid,text,text,uuid,uuid,jsonb,jsonb,jsonb,jsonb) to service_role;

-- Queue/room mutual exclusion is enforced under the same admission lock.
create function public.reject_room_while_queued() returns trigger language plpgsql set search_path='' as $$
declare entrant uuid;
begin
  if tg_op='INSERT' then entrant:=new.host_id;
  elsif new.guest_id is distinct from old.guest_id then entrant:=new.guest_id;
  end if;
  if entrant is not null and exists(select 1 from public.matchmaking_queue
    where player_id=entrant and expires_at>clock_timestamp()) then
    raise exception 'Cancel Quick Match before joining a room' using errcode='P9001';
  end if;
  return new;
end;
$$;
revoke all on function public.reject_room_while_queued() from public,anon,authenticated;
create trigger reject_room_while_queued before insert or update of guest_id on public.private_rooms
  for each row execute function public.reject_room_while_queued();

create function public.start_online_clock() returns trigger language plpgsql set search_path='' as $$
begin
  if new.timed and new.status='PLANNING' then
    select clock_timestamp()+make_interval(secs=>planning_seconds),max_missed_turns
      into new.planning_deadline,new.inactivity_limit
      from public.online_settings where id=1;
  end if;
  return new;
end;
$$;
revoke all on function public.start_online_clock() from public,anon,authenticated;
create trigger start_online_clock before insert on public.matches
  for each row execute function public.start_online_clock();

create function public.record_match_abandonment() returns trigger language plpgsql set search_path='' as $$
begin
  new.result_reason:='ABANDONMENT';
  new.planning_deadline:=null;
  new.presentation_deadline:=null;
  new.resolution_owner:=null;
  new.resolution_lease_expires_at:=null;
  return new;
end;
$$;
revoke all on function public.record_match_abandonment() from public,anon,authenticated;
create trigger record_match_abandonment before update of status on public.matches
  for each row when (old.status is distinct from new.status and new.status='ABANDONED')
  execute function public.record_match_abandonment();

create function public.record_online_submission() returns trigger language plpgsql set search_path='' as $$
begin
  update public.match_players
    set missed_turns=case when new.automatic_pass then missed_turns+1 else 0 end
    where match_id=new.match_id and player_id=new.player_id;
  return new;
end;
$$;
revoke all on function public.record_online_submission() from public,anon,authenticated;
create trigger record_online_submission after insert on public.match_turn_submissions
  for each row execute function public.record_online_submission();

create function public.reconcile_online_deadline(p_match_id uuid,p_actor uuid default null)
returns jsonb language plpgsql set search_path='' as $$
declare
  game public.matches;
  settings public.online_settings;
  at_time timestamptz;
  misses integer;
  v_winner text;
  winner_id uuid;
  next_turn smallint;
  next_status text;
begin
  select * into game from public.matches where id=p_match_id for update;
  if not found or not game.timed then return '{}'::jsonb; end if;
  if p_actor is not null and not exists(select 1 from public.match_players where match_id=p_match_id and player_id=p_actor) then
    return '{}'::jsonb;
  end if;
  if game.status not in ('PLANNING','RESOLVING','PRESENTATION') then return '{}'::jsonb; end if;
  at_time:=clock_timestamp();
  if p_actor is not null then
    update public.match_players set last_seen_at=at_time where match_id=p_match_id and player_id=p_actor
      and last_seen_at<=at_time-interval '20 seconds';
  end if;
  if game.status='PLANNING' and game.planning_deadline<=at_time then
    insert into public.match_turn_submissions(match_id,player_id,turn_number,submitted_actions,locked,command_id,
      submitted_at,locked_at,automatic_pass)
    select game.id,mp.player_id,game.current_turn,'[]'::jsonb,true,gen_random_uuid(),at_time,at_time,true
      from public.match_players mp where mp.match_id=game.id
    on conflict(match_id,player_id,turn_number) do nothing;
    return jsonb_build_object('resolve',true,'revision',game.state_revision,'turn',game.current_turn);
  end if;
  if game.status='PLANNING' and (select count(*) from public.match_turn_submissions
       where match_id=game.id and turn_number=game.current_turn and locked)=2 then
    return jsonb_build_object('resolve',true,'revision',game.state_revision,'turn',game.current_turn);
  end if;
  if game.status='RESOLVING' and game.resolution_lease_expires_at<=at_time then
    return jsonb_build_object('resolve',true,'revision',game.state_revision,'turn',game.current_turn);
  end if;
  if game.status<>'PRESENTATION' or game.presentation_deadline>at_time then return '{}'::jsonb; end if;

  select * into settings from public.online_settings where id=1;
  select count(*) into misses from public.match_players where match_id=game.id and missed_turns>=game.inactivity_limit;
  if misses=2 then
    next_status:='ABANDONED';
    update public.matches set status=next_status,state_revision=state_revision+1, result=null,
      result_reason='ABANDONMENT', presentation_deadline=null where id=game.id;
  elsif game.result is not null and game.result<>'null'::jsonb then
    next_status:='COMPLETED';
    v_winner:=game.result->>'winner';
    select player_id into winner_id from public.match_players where match_id=game.id and faction=v_winner;
    update public.matches set status=next_status,state_revision=state_revision+1,completed_at=at_time,
      winner_side=v_winner, winner_player_id=winner_id, result_reason=game.result->>'reason',
      presentation_deadline=null where id=game.id;
  else
    next_status:='PLANNING';
    select (state->>'turn')::smallint into next_turn from public.match_private_state where match_id=game.id;
    update public.matches set status=next_status,state_revision=state_revision+1,current_turn=next_turn,
      presentation_deadline=null,planning_deadline=at_time+make_interval(secs=>settings.planning_seconds)
      where id=game.id;
  end if;
  if next_status in ('COMPLETED','ABANDONED') then
    update public.match_players set participation_status=next_status where match_id=game.id;
  end if;
  perform realtime.send('{}'::jsonb,'match_sync','match:'||game.id::text,true);
  return jsonb_build_object('advanced',true);
end;
$$;
revoke all on function public.reconcile_online_deadline(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reconcile_online_deadline(uuid,uuid) to service_role;

create function public.due_online_matches()
returns setof uuid language sql stable set search_path='' as $$
  select id from public.matches where timed and (
    (status='PLANNING' and planning_deadline<=statement_timestamp()) or
    (status='RESOLVING' and resolution_lease_expires_at<=statement_timestamp()) or
    (status='PRESENTATION' and presentation_deadline<=statement_timestamp()))
  order by last_activity_at,id limit 25
$$;
revoke all on function public.due_online_matches() from public,anon,authenticated;
grant execute on function public.due_online_matches() to service_role;

create or replace function public.get_match_server_snapshot(p_match_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
  v_state jsonb;
  v_seats jsonb;
  v_identities jsonb;
  v_submissions jsonb;
  v_latest integer;
  v_earliest integer;
begin
  if p_match_id is null then
    return jsonb_build_object('status', 'INVALID_REQUEST');
  end if;
  select * into v_match from public.matches m where m.id = p_match_id;
  if not found then
    return jsonb_build_object('status', 'NOT_FOUND');
  end if;

  select mps.state into v_state
    from public.match_private_state mps
   where mps.match_id = p_match_id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'matchId', mp.match_id,
      'playerId', mp.player_id,
      'faction', mp.faction,
      'participationStatus', mp.participation_status,
      'acknowledgedRevision', mp.acknowledged_revision,
      'joinedAt', mp.joined_at,
      'lastSeenAt', mp.last_seen_at,
      'deckSnapshot', mp.deck_snapshot, 'missedTurns', mp.missed_turns
    ) order by mp.faction desc), '[]'::jsonb)
    into v_seats
    from public.match_players mp
   where mp.match_id = p_match_id;

  select coalesce(jsonb_object_agg(p.user_id::text, jsonb_build_object(
      'userId', p.user_id,
      'username', p.username,
      'displayName', p.display_name,
      'avatarAssetId', p.avatar_asset_id
    )), '{}'::jsonb)
    into v_identities
    from public.profiles p
   where p.user_id in (select mp.player_id from public.match_players mp where mp.match_id = p_match_id);

  select coalesce(jsonb_agg(jsonb_build_object(
      'matchId', s.match_id,
      'playerId', s.player_id,
      'turnNumber', s.turn_number,
      'actions', s.submitted_actions,
      'locked', s.locked,
      'commandId', s.command_id,
      'submittedAt', s.submitted_at,
      'lockedAt', s.locked_at
    ) order by s.turn_number, s.player_id), '[]'::jsonb)
    into v_submissions
    from public.match_turn_submissions s
   where s.match_id = p_match_id;

  select max(me.sequence), min(me.sequence)
    into v_latest, v_earliest
    from public.match_events me
   where me.match_id = p_match_id;

  return jsonb_build_object(
    'status', 'OK',
    'match', jsonb_build_object(
      'matchId', v_match.id,
      'matchType', v_match.match_type,
      'rulesVersion', v_match.rules_version,
      'contentVersion', v_match.content_version,
      'status', v_match.status,
      'currentTurn', v_match.current_turn, 'timed', v_match.timed, 'inactivityLimit', v_match.inactivity_limit,
      'stateRevision', v_match.state_revision,
      'planningDeadline', v_match.planning_deadline,
      'presentationDeadline', v_match.presentation_deadline,
      'winnerSide', v_match.winner_side,
      'winnerPlayerId', v_match.winner_player_id,
      'resultReason', v_match.result_reason,
      'createdAt', v_match.created_at,
      'startedAt', v_match.started_at,
      'completedAt', v_match.completed_at,
      'lastActivityAt', v_match.last_activity_at
    ),
    'seats', v_seats,
    'state', v_state,
    'identities', v_identities,
    'submissions', v_submissions,
    'latestEventSequence', coalesce(v_latest, 0),
    'earliestEventSequence', v_earliest,
    'resolutionRange', case
      when v_match.last_resolution_from_seq is null then null
      else jsonb_build_object(
        'turnNumber', v_match.last_resolved_turn,
        'fromSequence', v_match.last_resolution_from_seq,
        'toSequence', v_match.last_resolution_to_seq
      )
    end,
    'concessionCommandId', v_match.concession_command_id
  );
end;
$$;

create or replace function public.lock_online_turn_submission(
  p_match_id uuid,
  p_player_id uuid,
  p_turn smallint,
  p_expected_revision integer,
  p_actions jsonb,
  p_command_id uuid,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
  v_existing public.match_turn_submissions;
  v_submission public.match_turn_submissions;
  v_locked_count integer := 0;
  v_other integer := 0;
  v_submission_json jsonb;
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
    from public.match_turn_submissions s
   where s.match_id = p_match_id and s.player_id = p_player_id and s.turn_number = p_turn;
  if found then
    v_submission_json := jsonb_build_object(
      'matchId', v_existing.match_id, 'playerId', v_existing.player_id,
      'turnNumber', v_existing.turn_number, 'actions', v_existing.submitted_actions,
      'locked', v_existing.locked, 'commandId', v_existing.command_id,
      'submittedAt', v_existing.submitted_at, 'lockedAt', v_existing.locked_at
    );
    if v_existing.command_id = p_command_id and v_existing.locked and v_existing.submitted_actions = p_actions then
      select count(*) into v_locked_count
        from public.match_turn_submissions s
       where s.match_id = p_match_id and s.turn_number = p_turn and s.locked;
      return jsonb_build_object(
        'status', 'DUPLICATE', 'bothLocked', v_locked_count >= 2,
        'stateRevision', v_match.state_revision, 'submission', v_submission_json
      );
    elsif v_existing.command_id = p_command_id then
      return jsonb_build_object('status', 'COMMAND_ID_CONFLICT');
    else
      return jsonb_build_object('status', 'SUBMISSION_LOCKED', 'stateRevision', v_match.state_revision);
    end if;
  end if;

  select count(*) into v_other
    from public.match_turn_submissions s
   where s.command_id = p_command_id;
  if v_other > 0 then
    return jsonb_build_object('status', 'COMMAND_ID_CONFLICT');
  end if;

  if v_match.status <> 'PLANNING' then
    return jsonb_build_object('status', 'MATCH_NOT_PLANNING', 'stateRevision', v_match.state_revision);
  end if;
  if v_match.current_turn <> p_turn then
    return jsonb_build_object('status', 'TURN_MISMATCH', 'stateRevision', v_match.state_revision);
  end if;
  if v_match.state_revision <> p_expected_revision then
    return jsonb_build_object('status', 'REVISION_CONFLICT', 'stateRevision', v_match.state_revision);
  end if;
  if v_match.timed then p_now:=clock_timestamp(); end if;
  if v_match.planning_deadline is not null and p_now >= v_match.planning_deadline then
    return jsonb_build_object('status', 'DEADLINE_EXPIRED', 'stateRevision', v_match.state_revision);
  end if;
  if p_actions is null or jsonb_typeof(p_actions) <> 'array' then
    return jsonb_build_object('status', 'INVALID_REQUEST', 'stateRevision', v_match.state_revision);
  end if;

  begin
    insert into public.match_turn_submissions (
      match_id, player_id, turn_number, submitted_actions, locked,
      command_id, submitted_at, locked_at
    ) values (
      p_match_id, p_player_id, p_turn, p_actions, true, p_command_id, p_now, p_now
    )
    returning * into v_submission;
  exception when unique_violation then
    return jsonb_build_object('status', 'COMMAND_ID_CONFLICT');
  end;

  select count(*) into v_locked_count
    from public.match_turn_submissions s
   where s.match_id = p_match_id and s.turn_number = p_turn and s.locked;
  v_submission_json := jsonb_build_object(
    'matchId', v_submission.match_id, 'playerId', v_submission.player_id,
    'turnNumber', v_submission.turn_number, 'actions', v_submission.submitted_actions,
    'locked', v_submission.locked, 'commandId', v_submission.command_id,
    'submittedAt', v_submission.submitted_at, 'lockedAt', v_submission.locked_at
  );
  return jsonb_build_object(
    'status', 'LOCKED', 'bothLocked', v_locked_count >= 2,
    'stateRevision', v_match.state_revision, 'submission', v_submission_json
  );
end;
$$;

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
  if v_match.timed or (v_ack_count < 2 and not exists (select 1 from public.private_rooms where match_id = p_match_id)) then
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

