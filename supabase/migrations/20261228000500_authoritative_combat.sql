-- Tin Elaka — Phase 9C authoritative server-side combat
-- Additive migration on top of Phase 9A/9B.
--
-- * Server-only columns track resolution leases, pending result and event ranges.
-- * Service-role-only RPCs provide transactional initialization, turn locking,
--   recoverable resolution ownership (compare-and-swap + lease), presentation
--   acknowledgement, concession completion and visibility-filtered event reads.
-- * Clients never execute these RPCs directly: the Edge Function authenticates the
--   caller first and invokes them with the service role. Existing RLS policies stay
--   in force; `matches` client SELECT is narrowed to explicit public columns.

/* ------------------------------------------------------------------ */
/* Additive server-only columns and acknowledgement table              */
/* ------------------------------------------------------------------ */

alter table public.matches
  add column result jsonb,
  add column resolution_owner uuid,
  add column resolution_lease_expires_at timestamptz,
  add column last_resolved_turn smallint,
  add column last_resolution_from_seq integer,
  add column last_resolution_to_seq integer,
  add column concession_command_id uuid,
  add column conceded_by_side text;

alter table public.matches
  add constraint matches_result_object_check
    check (result is null or jsonb_typeof(result) = 'object'),
  add constraint matches_resolution_lease_check
    check ((resolution_owner is null) = (resolution_lease_expires_at is null)),
  add constraint matches_last_resolved_turn_check
    check (last_resolved_turn is null or last_resolved_turn between 1 and 6),
  add constraint matches_resolution_range_check
    check (
      (last_resolution_from_seq is null) = (last_resolution_to_seq is null)
      and (last_resolution_from_seq is null or (last_resolution_from_seq >= 1 and last_resolution_to_seq >= last_resolution_from_seq))
    ),
  add constraint matches_concession_side_check
    check (conceded_by_side is null or conceded_by_side in ('GUARDIAN', 'SHADOW'));

create table public.match_presentation_acks (
  match_id uuid not null,
  player_id uuid not null,
  revision integer not null,
  command_id uuid not null,
  acked_at timestamptz not null default now(),
  primary key (match_id, player_id, revision),
  constraint match_presentation_acks_player_fk foreign key (match_id, player_id)
    references public.match_players (match_id, player_id) on delete cascade,
  constraint match_presentation_acks_revision_check check (revision >= 0),
  constraint match_presentation_acks_command_id_key unique (command_id)
);

alter table public.match_presentation_acks enable row level security;
revoke all on table public.match_presentation_acks from anon, authenticated;
grant all on table public.match_presentation_acks to service_role;

-- Clients keep read-only participant access to public match fields only; internal
-- lease tokens and command receipts stay server-only even on the matches row.
revoke select on table public.matches from anon, authenticated;
grant select (
  id, rules_version, content_version, match_type, status, current_turn,
  state_revision, planning_deadline, presentation_deadline, winner_side,
  winner_player_id, result_reason, result, created_at, started_at,
  completed_at, updated_at, last_activity_at, last_resolved_turn,
  last_resolution_from_seq, last_resolution_to_seq
) on table public.matches to authenticated;

/* ------------------------------------------------------------------ */
/* Authoritative snapshot read (service_role only)                     */
/* ------------------------------------------------------------------ */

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
      'deckSnapshot', mp.deck_snapshot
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
      'currentTurn', v_match.current_turn,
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

/* ------------------------------------------------------------------ */
/* Authorized event stream (service_role only)                         */
/* ------------------------------------------------------------------ */

create or replace function public.fetch_authorized_match_events(
  p_match_id uuid,
  p_actor_id uuid,
  p_after_sequence integer default 0,
  p_limit integer default 200
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_faction text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 200), 500));
  v_after integer := greatest(coalesce(p_after_sequence, 0), 0);
  v_events jsonb;
  v_has_more boolean;
  v_latest integer;
  v_earliest integer;
begin
  select mp.faction into v_faction
    from public.match_players mp
   where mp.match_id = p_match_id
     and mp.player_id = p_actor_id;
  if not found then
    return jsonb_build_object('status', 'NOT_A_PARTICIPANT');
  end if;

  with visible as (
    select me.sequence, me.match_id, me.turn_number, me.visibility,
           me.state_revision, me.payload, me.created_at
      from public.match_events me
     where me.match_id = p_match_id
       and me.sequence > v_after
       and (me.visibility = 'PUBLIC' or me.visibility = v_faction)
     order by me.sequence
     limit v_limit + 1
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'matchId', visible.match_id,
      'sequence', visible.sequence,
      'turnNumber', visible.turn_number,
      'visibility', visible.visibility,
      'stateRevision', visible.state_revision,
      'event', visible.payload,
      'createdAt', visible.created_at
    ) order by visible.sequence), '[]'::jsonb),
    (count(*) > v_limit)
    into v_events, v_has_more
    from visible;

  select max(me.sequence), min(me.sequence)
    into v_latest, v_earliest
    from public.match_events me
   where me.match_id = p_match_id;

  return jsonb_build_object(
    'status', 'OK',
    'events', v_events,
    'latestSequence', coalesce(v_latest, 0),
    'earliestAvailableSequence', v_earliest,
    'hasMore', coalesce(v_has_more, false)
  );
end;
$$;

/* ------------------------------------------------------------------ */
/* Transactional match initialization                                  */
/* ------------------------------------------------------------------ */

create or replace function public.create_authoritative_match(
  p_match_id uuid,
  p_rules_version text,
  p_content_version text,
  p_match_type text,
  p_guardian_id uuid,
  p_shadow_id uuid,
  p_guardian_deck jsonb,
  p_shadow_deck jsonb,
  p_state jsonb,
  p_events jsonb,
  p_planning_deadline timestamptz,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seq integer := 0;
  v_inserted integer := 0;
  v_event jsonb;
begin
  if p_match_id is null or p_guardian_id is null or p_shadow_id is null then
    return jsonb_build_object('status', 'INVALID_REQUEST');
  end if;
  if p_guardian_id = p_shadow_id then
    return jsonb_build_object('status', 'INVALID_REQUEST');
  end if;
  if p_match_type not in ('PRIVATE', 'MATCHMAKING') then
    return jsonb_build_object('status', 'INVALID_REQUEST');
  end if;
  if jsonb_typeof(p_guardian_deck) <> 'object'
     or jsonb_typeof(p_shadow_deck) <> 'object'
     or p_guardian_deck->>'faction' <> 'GUARDIAN'
     or p_shadow_deck->>'faction' <> 'SHADOW'
     or jsonb_typeof(p_guardian_deck->'cardIds') <> 'array'
     or jsonb_typeof(p_shadow_deck->'cardIds') <> 'array'
     or jsonb_array_length(p_guardian_deck->'cardIds') <> 12
     or jsonb_array_length(p_shadow_deck->'cardIds') <> 12
     or jsonb_typeof(p_state) <> 'object' then
    return jsonb_build_object('status', 'INVALID_REQUEST');
  end if;

  insert into public.matches (
    id, rules_version, content_version, match_type, status, current_turn,
    state_revision, planning_deadline, created_at, started_at, updated_at, last_activity_at
  ) values (
    p_match_id, p_rules_version, p_content_version, p_match_type, 'PLANNING', 1,
    1, p_planning_deadline, p_now, p_now, p_now, p_now
  )
  on conflict (id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return jsonb_build_object('status', 'EXISTS');
  end if;

  insert into public.match_players (
    match_id, player_id, faction, deck_snapshot, participation_status,
    acknowledged_revision, joined_at, last_seen_at
  ) values
    (p_match_id, p_guardian_id, 'GUARDIAN', p_guardian_deck, 'ACTIVE', 0, p_now, p_now),
    (p_match_id, p_shadow_id, 'SHADOW', p_shadow_deck, 'ACTIVE', 0, p_now, p_now);

  insert into public.match_private_state (match_id, state, updated_at)
  values (p_match_id, p_state, p_now);

  for v_event in select value from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) loop
    v_seq := v_seq + 1;
    insert into public.match_events (
      match_id, sequence, turn_number, visibility, state_revision, event_type, payload, created_at
    ) values (
      p_match_id, v_seq, (v_event->>'turnNumber')::smallint, v_event->>'visibility',
      1, v_event->>'eventType', coalesce(v_event->'event', '{}'::jsonb), p_now
    );
  end loop;

  return jsonb_build_object(
    'status', 'CREATED',
    'stateRevision', 1,
    'latestEventSequence', v_seq
  );
end;
$$;

/* ------------------------------------------------------------------ */
/* Atomic turn lock (idempotent by command_id)                         */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/* Recoverable resolution ownership (CAS + lease)                      */
/* ------------------------------------------------------------------ */

create or replace function public.claim_match_resolution(
  p_match_id uuid,
  p_expected_revision integer,
  p_owner uuid,
  p_now timestamptz default now(),
  p_lease_seconds integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
  v_locked_count integer := 0;
  v_lease_until timestamptz := p_now + make_interval(secs => greatest(1, coalesce(p_lease_seconds, 30)));
begin
  select * into v_match from public.matches m where m.id = p_match_id for update;
  if not found then
    return jsonb_build_object('status', 'MATCH_NOT_FOUND');
  end if;

  if v_match.status = 'RESOLVING' and v_match.state_revision = p_expected_revision then
    if v_match.resolution_owner is not null
       and v_match.resolution_owner <> p_owner
       and v_match.resolution_lease_expires_at is not null
       and v_match.resolution_lease_expires_at > p_now then
      return jsonb_build_object('status', 'BUSY', 'stateRevision', v_match.state_revision);
    end if;
    update public.matches m
       set resolution_owner = p_owner, resolution_lease_expires_at = v_lease_until
     where m.id = p_match_id;
    return jsonb_build_object(
      'status', 'CLAIMED', 'stateRevision', v_match.state_revision,
      'turnNumber', v_match.current_turn, 'resumed', true
    );
  end if;

  if v_match.state_revision <> p_expected_revision then
    if v_match.state_revision > p_expected_revision then
      return jsonb_build_object(
        'status', 'ALREADY_RESOLVED', 'stateRevision', v_match.state_revision,
        'matchStatus', v_match.status
      );
    end if;
    return jsonb_build_object('status', 'REVISION_CONFLICT', 'stateRevision', v_match.state_revision);
  end if;

  if v_match.status <> 'PLANNING' then
    return jsonb_build_object(
      'status', 'NOT_READY', 'stateRevision', v_match.state_revision, 'matchStatus', v_match.status
    );
  end if;

  select count(*) into v_locked_count
    from public.match_turn_submissions s
   where s.match_id = p_match_id and s.turn_number = v_match.current_turn and s.locked;
  if v_locked_count < 2 then
    return jsonb_build_object(
      'status', 'NOT_READY', 'stateRevision', v_match.state_revision, 'matchStatus', v_match.status
    );
  end if;

  update public.matches m
     set status = 'RESOLVING',
         resolution_owner = p_owner,
         resolution_lease_expires_at = v_lease_until
   where m.id = p_match_id;
  return jsonb_build_object(
    'status', 'CLAIMED', 'stateRevision', v_match.state_revision,
    'turnNumber', v_match.current_turn, 'resumed', false
  );
end;
$$;

/* ------------------------------------------------------------------ */
/* Transactional resolution commit                                     */
/* ------------------------------------------------------------------ */

create or replace function public.commit_match_resolution(
  p_match_id uuid,
  p_owner uuid,
  p_expected_revision integer,
  p_new_state jsonb,
  p_events jsonb,
  p_resolved_turn smallint,
  p_presentation_deadline timestamptz,
  p_result jsonb,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
  v_seq integer := 0;
  v_event jsonb;
  v_from integer := null;
  v_to integer := null;
  v_new_revision integer;
  v_result jsonb;
begin
  select * into v_match from public.matches m where m.id = p_match_id for update;
  if not found then
    return jsonb_build_object('status', 'MATCH_NOT_FOUND');
  end if;
  if v_match.status <> 'RESOLVING'
     or v_match.resolution_owner is distinct from p_owner
     or v_match.state_revision <> p_expected_revision then
    return jsonb_build_object(
      'status', 'LOST_CLAIM', 'stateRevision', v_match.state_revision, 'matchStatus', v_match.status
    );
  end if;
  if p_new_state is null or jsonb_typeof(p_new_state) <> 'object'
     or (p_events is not null and jsonb_typeof(p_events) <> 'array') then
    return jsonb_build_object('status', 'INVALID_REQUEST', 'stateRevision', v_match.state_revision);
  end if;
  v_result := case
    when p_result is null or jsonb_typeof(p_result) = 'null' then null
    else p_result
  end;

  update public.match_private_state mps
     set state = p_new_state
   where mps.match_id = p_match_id;

  select coalesce(max(me.sequence), 0) into v_seq
    from public.match_events me
   where me.match_id = p_match_id;

  for v_event in select value from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) loop
    v_seq := v_seq + 1;
    if v_from is null then
      v_from := v_seq;
    end if;
    insert into public.match_events (
      match_id, sequence, turn_number, visibility, state_revision, event_type, payload, created_at
    ) values (
      p_match_id, v_seq, (v_event->>'turnNumber')::smallint, v_event->>'visibility',
      p_expected_revision + 1, v_event->>'eventType', coalesce(v_event->'event', '{}'::jsonb), p_now
    );
  end loop;
  if v_from is null then
    v_to := null;
  else
    v_to := v_seq;
  end if;

  v_new_revision := p_expected_revision + 1;

  update public.matches m
     set status = 'PRESENTATION',
         state_revision = v_new_revision,
         current_turn = p_resolved_turn,
         planning_deadline = null,
         presentation_deadline = p_presentation_deadline,
         last_resolved_turn = p_resolved_turn,
         last_resolution_from_seq = v_from,
         last_resolution_to_seq = v_to,
         result = coalesce(v_result, m.result),
         resolution_owner = null,
         resolution_lease_expires_at = null
   where m.id = p_match_id;

  return jsonb_build_object(
    'status', 'COMMITTED',
    'stateRevision', v_new_revision,
    'fromSequence', v_from,
    'toSequence', v_to,
    'turnNumber', p_resolved_turn
  );
end;
$$;

/* ------------------------------------------------------------------ */
/* Presentation acknowledgement and completion                         */
/* ------------------------------------------------------------------ */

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
  if v_ack_count < 2 then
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
         planning_deadline = p_planning_deadline,
         presentation_deadline = null
   where m.id = p_match_id;
  return jsonb_build_object(
    'status', 'PLANNING', 'duplicate', false, 'stateRevision', v_new_revision,
    'currentTurn', coalesce(v_next_turn, v_match.current_turn),
    'planningDeadline', p_planning_deadline
  );
end;
$$;

/* ------------------------------------------------------------------ */
/* Concession completion (idempotent command id)                       */
/* ------------------------------------------------------------------ */

create or replace function public.complete_match_concession(
  p_match_id uuid,
  p_player_id uuid,
  p_expected_revision integer,
  p_command_id uuid,
  p_new_state jsonb,
  p_events jsonb,
  p_result jsonb,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
  v_side text;
  v_seq integer := 0;
  v_event jsonb;
  v_from integer := null;
  v_to integer := null;
  v_new_revision integer;
  v_winner text;
  v_reason text;
  v_winner_player uuid := null;
begin
  select * into v_match from public.matches m where m.id = p_match_id for update;
  if not found then
    return jsonb_build_object('status', 'MATCH_NOT_FOUND');
  end if;
  select mp.faction into v_side
    from public.match_players mp
   where mp.match_id = p_match_id and mp.player_id = p_player_id;
  if not found then
    return jsonb_build_object('status', 'NOT_A_PARTICIPANT');
  end if;

  if v_match.status = 'COMPLETED' then
    if v_match.result_reason = 'CONCESSION'
       and v_match.concession_command_id = p_command_id
       and v_match.conceded_by_side = v_side then
      return jsonb_build_object(
        'status', 'DUPLICATE', 'stateRevision', v_match.state_revision, 'matchStatus', 'COMPLETED'
      );
    end if;
    return jsonb_build_object(
      'status', 'MATCH_ALREADY_FINISHED', 'stateRevision', v_match.state_revision
    );
  end if;
  if v_match.status = 'ABANDONED' then
    return jsonb_build_object(
      'status', 'MATCH_ALREADY_FINISHED', 'stateRevision', v_match.state_revision
    );
  end if;
  if v_match.status = 'RESOLVING' then
    return jsonb_build_object('status', 'REVISION_CONFLICT', 'stateRevision', v_match.state_revision);
  end if;
  if v_match.status not in ('PLANNING', 'PRESENTATION') then
    return jsonb_build_object('status', 'MATCH_NOT_PLANNING', 'stateRevision', v_match.state_revision);
  end if;
  if v_match.state_revision <> p_expected_revision then
    return jsonb_build_object('status', 'REVISION_CONFLICT', 'stateRevision', v_match.state_revision);
  end if;
  if exists (select 1 from public.match_turn_submissions s where s.command_id = p_command_id)
     or exists (select 1 from public.match_presentation_acks a where a.command_id = p_command_id) then
    return jsonb_build_object('status', 'COMMAND_ID_CONFLICT');
  end if;
  if p_result is null or jsonb_typeof(p_result) <> 'object' or p_new_state is null then
    return jsonb_build_object('status', 'INVALID_REQUEST');
  end if;

  update public.match_private_state mps
     set state = p_new_state
   where mps.match_id = p_match_id;

  select coalesce(max(me.sequence), 0) into v_seq
    from public.match_events me
   where me.match_id = p_match_id;
  for v_event in select value from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) loop
    v_seq := v_seq + 1;
    if v_from is null then
      v_from := v_seq;
    end if;
    insert into public.match_events (
      match_id, sequence, turn_number, visibility, state_revision, event_type, payload, created_at
    ) values (
      p_match_id, v_seq, (v_event->>'turnNumber')::smallint, v_event->>'visibility',
      p_expected_revision + 1, v_event->>'eventType', coalesce(v_event->'event', '{}'::jsonb), p_now
    );
  end loop;
  if v_from is null then
    v_to := null;
  else
    v_to := v_seq;
  end if;
  v_new_revision := p_expected_revision + 1;

  v_winner := p_result->>'winner';
  v_reason := p_result->>'reason';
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
         result = p_result,
         planning_deadline = null,
         presentation_deadline = null,
         last_resolved_turn = (p_new_state->>'turn')::smallint,
         last_resolution_from_seq = v_from,
         last_resolution_to_seq = v_to,
         resolution_owner = null,
         resolution_lease_expires_at = null,
         concession_command_id = p_command_id,
         conceded_by_side = v_side
   where m.id = p_match_id;

  update public.match_players mp
     set participation_status = 'COMPLETED', last_seen_at = p_now
   where mp.match_id = p_match_id;

  return jsonb_build_object(
    'status', 'COMMITTED', 'duplicate', false, 'stateRevision', v_new_revision,
    'fromSequence', v_from, 'toSequence', v_to,
    'winnerSide', v_winner, 'winnerPlayerId', v_winner_player,
    'resultReason', v_reason, 'completedAt', p_now, 'concededBy', v_side
  );
end;
$$;

/* ------------------------------------------------------------------ */
/* Function privileges: trusted Edge Function only                     */
/* ------------------------------------------------------------------ */

revoke all on function public.get_match_server_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.get_match_server_snapshot(uuid) to service_role;

revoke all on function public.fetch_authorized_match_events(uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.fetch_authorized_match_events(uuid, uuid, integer, integer) to service_role;

revoke all on function public.create_authoritative_match(uuid, text, text, text, uuid, uuid, jsonb, jsonb, jsonb, jsonb, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.create_authoritative_match(uuid, text, text, text, uuid, uuid, jsonb, jsonb, jsonb, jsonb, timestamptz, timestamptz) to service_role;

revoke all on function public.lock_online_turn_submission(uuid, uuid, smallint, integer, jsonb, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.lock_online_turn_submission(uuid, uuid, smallint, integer, jsonb, uuid, timestamptz) to service_role;

revoke all on function public.claim_match_resolution(uuid, integer, uuid, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.claim_match_resolution(uuid, integer, uuid, timestamptz, integer) to service_role;

revoke all on function public.commit_match_resolution(uuid, uuid, integer, jsonb, jsonb, smallint, timestamptz, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.commit_match_resolution(uuid, uuid, integer, jsonb, jsonb, smallint, timestamptz, jsonb, timestamptz) to service_role;

revoke all on function public.ack_match_presentation(uuid, uuid, integer, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.ack_match_presentation(uuid, uuid, integer, uuid, timestamptz, timestamptz) to service_role;

revoke all on function public.complete_match_concession(uuid, uuid, integer, uuid, jsonb, jsonb, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.complete_match_concession(uuid, uuid, integer, uuid, jsonb, jsonb, jsonb, timestamptz) to service_role;
