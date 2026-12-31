begin;

-- The existing deck columns hold the Alokjoti choice for new entries.
-- Legacy tickets can finish with their saved deck and the opposite starter.
alter table public.matchmaking_queue add column shadow_deck_id uuid;
alter table public.matchmaking_queue add column shadow_deck_revision integer;

create or replace function public.first_queue_seats(p_at timestamptz)
returns setof public.matchmaking_queue language sql stable set search_path = '' as $$
  select distinct on (q.preferred_faction) q.*
  from public.matchmaking_queue q
  where q.expires_at > p_at and q.shadow_deck_id is null and public.queue_deck_current(q)
  order by q.preferred_faction, q.queued_at, q.player_id
$$;

create function public.random_queue_decks_current(p_queue public.matchmaking_queue)
returns boolean language sql stable set search_path = '' as $$
  select public.queue_deck_current(p_queue) and (
    p_queue.shadow_deck_id is null
    or p_queue.shadow_deck_id = '00000000-0000-4000-8000-000000000002'
    or exists (select 1 from public.player_decks d
      where d.id = p_queue.shadow_deck_id and d.owner_id = p_queue.player_id
        and d.faction = 'SHADOW' and d.revision = p_queue.shadow_deck_revision))
$$;

create function public.random_queue_seat(p_queue public.matchmaking_queue, p_side text)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('playerId', p_queue.player_id,
    'deckId', case
      when p_side = p_queue.preferred_faction then p_queue.deck_id
      when p_side = 'GUARDIAN' then '00000000-0000-4000-8000-000000000001'::uuid
      else coalesce(p_queue.shadow_deck_id, '00000000-0000-4000-8000-000000000002'::uuid) end,
    'deckRevision', case
      when p_side = p_queue.preferred_faction then p_queue.deck_revision
      when p_side = 'SHADOW' then p_queue.shadow_deck_revision end)
$$;

create function public.random_queue_candidates(p_at timestamptz)
returns setof public.matchmaking_queue language sql stable set search_path = '' as $$
  select q.* from public.matchmaking_queue q
  where q.expires_at > p_at and public.random_queue_decks_current(q)
  order by q.queued_at, q.player_id
  limit 2
$$;

create function public.random_casual_pair(p_actor uuid, p_at timestamptz)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  guardian public.matchmaking_queue;
  shadow public.matchmaking_queue;
  swap public.matchmaking_queue;
begin
  select q.* into guardian from public.random_queue_candidates(p_at) q order by q.queued_at, q.player_id limit 1;
  select q.* into shadow from public.random_queue_candidates(p_at) q order by q.queued_at, q.player_id offset 1 limit 1;
  if shadow.player_id is null or p_actor not in (guardian.player_id, shadow.player_id) then return null; end if;

  -- The first ticket's random UUID gives both polling players the same coin
  -- flip. Taking the first two tickets is independent of either deck choice.
  if strpos('01234567', left(guardian.ticket::text, 1)) = 0 then
    swap := shadow;
    shadow := guardian;
    guardian := swap;
  end if;
  return jsonb_build_object('matchId', guardian.ticket, 'shadowTicket', shadow.ticket,
    'guardian', public.random_queue_seat(guardian, 'GUARDIAN'), 'shadow', public.random_queue_seat(shadow, 'SHADOW'));
end;
$$;

create function public.random_casual_queue(p_actor uuid, p_action text,
  p_guardian_deck uuid default null, p_guardian_revision integer default null,
  p_shadow_deck uuid default null, p_shadow_revision integer default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  result jsonb;
  mine public.matchmaking_queue;
  at_time timestamptz;
begin
  if p_action = 'join' and p_shadow_deck is null then return jsonb_build_object('error', 'INVALID_DECK'); end if;
  -- Reuse the existing admission lock, lease, profile and room checks.
  result := public.casual_queue(p_actor, p_action, 'GUARDIAN', p_guardian_deck, p_guardian_revision);
  if not (result ? 'entry') then return result; end if;
  if p_action = 'join' then
    update public.matchmaking_queue set shadow_deck_id = p_shadow_deck, shadow_deck_revision = p_shadow_revision
    where player_id = p_actor returning * into mine;
  else
    select * into mine from public.matchmaking_queue where player_id = p_actor;
  end if;
  if not public.random_queue_decks_current(mine) then
    delete from public.matchmaking_queue where player_id = p_actor;
    return jsonb_build_object('error', 'DECK_CHANGED');
  end if;
  at_time := (result->'entry'->>'serverTime')::timestamptz;
  return (result - 'pair') || jsonb_build_object('pair', public.random_casual_pair(p_actor, at_time));
end;
$$;

create function public.random_casual_fallback(p_actor uuid, p_at timestamptz default statement_timestamp())
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  mine public.matchmaking_queue;
  opponent_id uuid;
  human_is_guardian boolean;
  human_seat jsonb;
  opponent_seat jsonb;
begin
  if not exists (select 1 from public.online_settings
      where id = 1 and online_enabled and matchmaking_enabled and admissions_enabled) then return null; end if;
  select * into mine from public.matchmaking_queue
    where player_id = p_actor and expires_at > p_at and queued_at <= p_at - interval '12 seconds';
  if not found or not public.random_queue_decks_current(mine) then return null; end if;
  if exists (select 1 from public.random_queue_candidates(p_at) where player_id <> p_actor) then return null; end if;
  select player_id into opponent_id from public.quick_match_opponents
    order by hashtextextended(mine.ticket::text || player_id::text, 0) limit 1;
  if opponent_id is null then return null; end if;

  human_is_guardian := strpos('01234567', left(mine.ticket::text, 1)) > 0;
  human_seat := public.random_queue_seat(mine, case when human_is_guardian then 'GUARDIAN' else 'SHADOW' end);
  opponent_seat := jsonb_build_object('playerId', opponent_id, 'deckId', case when human_is_guardian
    then '00000000-0000-4000-8000-000000000002' else '00000000-0000-4000-8000-000000000001' end);
  return jsonb_build_object('matchId', mine.ticket,
    'guardian', case when human_is_guardian then human_seat else opponent_seat end,
    'shadow', case when human_is_guardian then opponent_seat else human_seat end);
end;
$$;

create function public.start_random_casual_match(p_match_id uuid, p_shadow_ticket uuid, p_actor uuid,
  p_rules_version text, p_content_version text, p_guardian_id uuid, p_shadow_id uuid,
  p_guardian_deck jsonb, p_shadow_deck jsonb, p_state jsonb, p_events jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  settings public.online_settings;
  pairing jsonb;
  result jsonb;
  at_time timestamptz;
begin
  perform pg_advisory_xact_lock(195314518, 9);
  at_time := clock_timestamp();
  if exists (select 1 from public.matches where id = p_match_id) then return jsonb_build_object('status', 'EXISTS'); end if;
  select * into settings from public.online_settings where id = 1;
  if not coalesce(settings.online_enabled and settings.matchmaking_enabled, false) then
    return jsonb_build_object('error', 'ONLINE_DISABLED');
  end if;
  if not settings.admissions_enabled then return jsonb_build_object('error', 'MAINTENANCE'); end if;
  if (select count(*) from public.matches where status in ('WAITING_FOR_PLAYERS', 'PLANNING', 'RESOLVING', 'PRESENTATION'))
      >= settings.max_active_matches then return jsonb_build_object('error', 'BUSY'); end if;

  pairing := case when p_shadow_ticket is null then public.random_casual_fallback(p_actor, at_time)
    else public.random_casual_pair(p_actor, at_time) end;
  if pairing is null or (pairing->>'matchId')::uuid is distinct from p_match_id
    or (pairing->>'shadowTicket')::uuid is distinct from p_shadow_ticket
    or (pairing->'guardian'->>'playerId')::uuid is distinct from p_guardian_id
    or (pairing->'shadow'->>'playerId')::uuid is distinct from p_shadow_id
    or (pairing->'guardian'->>'deckId') is distinct from (p_guardian_deck->>'deckId')
    or (pairing->'shadow'->>'deckId') is distinct from (p_shadow_deck->>'deckId') then
    return jsonb_build_object('error', 'QUEUE_CHANGED');
  end if;
  if exists (select 1 from public.matches m join public.match_players mp on mp.match_id = m.id
      where mp.player_id in (p_guardian_id, p_shadow_id) and m.status in ('WAITING_FOR_PLAYERS', 'PLANNING', 'RESOLVING', 'PRESENTATION')
        and not exists (select 1 from public.quick_match_opponents where player_id = mp.player_id))
    or exists (select 1 from public.private_rooms where status = 'OPEN' and expires_at > at_time
      and (host_id in (p_guardian_id, p_shadow_id) or guest_id in (p_guardian_id, p_shadow_id))) then
    return jsonb_build_object('error', 'QUEUE_CHANGED');
  end if;
  perform 1 from public.player_decks where id in ((p_guardian_deck->>'deckId')::uuid, (p_shadow_deck->>'deckId')::uuid)
    order by id for share;
  if exists (select 1 from (values (p_guardian_id, pairing->'guardian', p_guardian_deck),
      (p_shadow_id, pairing->'shadow', p_shadow_deck)) v(player_id, seat, snapshot)
    where v.seat->>'deckId' not in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')
      and not exists (select 1 from public.player_decks d where d.id = (v.seat->>'deckId')::uuid
        and d.owner_id = v.player_id and d.revision = (v.seat->>'deckRevision')::integer
        and d.name = v.snapshot->>'name' and d.faction = v.snapshot->>'faction' and to_jsonb(d.card_ids) = v.snapshot->'cardIds')) then
    return jsonb_build_object('error', 'DECK_CHANGED');
  end if;
  result := public.create_authoritative_match(p_match_id, p_rules_version, p_content_version, 'MATCHMAKING',
    p_guardian_id, p_shadow_id, p_guardian_deck, p_shadow_deck, p_state, p_events, null);
  if result->>'status' = 'CREATED' then
    delete from public.matchmaking_queue where player_id in (p_guardian_id, p_shadow_id);
    perform realtime.send('{}'::jsonb, 'queue_sync', 'queue:' || p_actor::text, true);
    if p_shadow_ticket is not null then
      perform realtime.send('{}'::jsonb, 'queue_sync', 'queue:' ||
        (case when p_actor = p_guardian_id then p_shadow_id else p_guardian_id end)::text, true);
    end if;
  end if;
  return result;
end;
$$;

revoke all on function public.random_queue_decks_current(public.matchmaking_queue),
  public.random_queue_seat(public.matchmaking_queue, text), public.random_queue_candidates(timestamptz),
  public.random_casual_pair(uuid, timestamptz), public.random_casual_queue(uuid, text, uuid, integer, uuid, integer),
  public.random_casual_fallback(uuid, timestamptz),
  public.start_random_casual_match(uuid, uuid, uuid, text, text, uuid, uuid, jsonb, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.random_queue_decks_current(public.matchmaking_queue),
  public.random_queue_seat(public.matchmaking_queue, text), public.random_queue_candidates(timestamptz),
  public.random_casual_pair(uuid, timestamptz), public.random_casual_queue(uuid, text, uuid, integer, uuid, integer),
  public.random_casual_fallback(uuid, timestamptz),
  public.start_random_casual_match(uuid, uuid, uuid, text, text, uuid, uuid, jsonb, jsonb, jsonb, jsonb)
  to service_role;

commit;
