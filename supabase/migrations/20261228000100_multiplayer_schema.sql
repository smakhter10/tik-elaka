-- Tin Elaka — Phase 9A multiplayer schema (Combat V3.1)
-- Authoritative match tables are written only by trusted server code (service_role / Edge Functions).
-- Card and location definitions stay in the Vercel bundle; tables store identifiers and compact JSON.
-- Security (RLS, policies, grants) lives in 20261228000200_multiplayer_security.sql.

/* ------------------------------------------------------------------ */
/* Shared timestamp triggers                                           */
/* ------------------------------------------------------------------ */

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.set_match_activity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  new.last_activity_at = now();
  return new;
end;
$$;

/* ------------------------------------------------------------------ */
/* profiles                                                            */
/* ------------------------------------------------------------------ */

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  display_name text not null,
  avatar_asset_id text,
  preferred_faction text not null default 'GUARDIAN',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  constraint profiles_display_name_length check (display_name = btrim(display_name) and char_length(display_name) between 1 and 32),
  constraint profiles_avatar_asset_length check (avatar_asset_id is null or char_length(avatar_asset_id) between 1 and 64),
  constraint profiles_preferred_faction_check check (preferred_faction in ('GUARDIAN', 'SHADOW'))
);

-- Usernames are unique regardless of letter case.
create unique index profiles_username_lower_key on public.profiles (lower(username));

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Auto-create a public profile for every new Auth user without using the email address.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_username text;
  candidate text;
  suffix integer := 0;
begin
  base_username := 'player_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  candidate := base_username;
  while exists (select 1 from public.profiles p where lower(p.username) = lower(candidate)) loop
    suffix := suffix + 1;
    candidate := substr(base_username, 1, 13) || '_' || suffix::text;
  end loop;

  insert into public.profiles (user_id, username, display_name)
  values (new.id, candidate, 'Player ' || substr(candidate, 8, 6))
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

/* ------------------------------------------------------------------ */
/* player_decks                                                        */
/* ------------------------------------------------------------------ */

create table public.player_decks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  faction text not null,
  card_ids text[] not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint player_decks_name_length check (name = btrim(name) and char_length(name) between 1 and 48),
  constraint player_decks_faction_check check (faction in ('GUARDIAN', 'SHADOW')),
  constraint player_decks_card_count_check check (cardinality(card_ids) = 12),
  -- 12 comma-separated identity IDs: catches NULL elements, wrong shape and non-TE ids.
  constraint player_decks_card_ids_format check (array_to_string(card_ids, ',') ~ '^TE-[0-9]{3}(,TE-[0-9]{3}){11}$')
);

create index player_decks_owner_idx on public.player_decks (owner_id);
create unique index player_decks_owner_name_key on public.player_decks (owner_id, lower(name));

create trigger player_decks_set_updated_at
  before update on public.player_decks
  for each row execute function public.set_updated_at();

/* ------------------------------------------------------------------ */
/* matches and match_players                                           */
/* ------------------------------------------------------------------ */

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  rules_version text not null default '3.1',
  content_version text not null default '1.0.0',
  match_type text not null default 'PRIVATE',
  status text not null default 'WAITING_FOR_PLAYERS',
  current_turn smallint not null default 1,
  state_revision integer not null default 0,
  planning_deadline timestamptz,
  presentation_deadline timestamptz,
  winner_side text,
  winner_player_id uuid references auth.users (id) on delete set null,
  result_reason text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  constraint matches_rules_version_check check (char_length(rules_version) between 1 and 16),
  constraint matches_content_version_check check (char_length(content_version) between 1 and 32),
  constraint matches_type_check check (match_type in ('PRIVATE', 'MATCHMAKING')),
  constraint matches_status_check check (status in (
    'WAITING_FOR_PLAYERS', 'PLANNING', 'RESOLVING', 'PRESENTATION', 'COMPLETED', 'ABANDONED'
  )),
  constraint matches_turn_check check (current_turn between 1 and 6),
  constraint matches_revision_check check (state_revision >= 0),
  constraint matches_winner_side_check check (winner_side is null or winner_side in ('GUARDIAN', 'SHADOW', 'DRAW')),
  constraint matches_result_reason_check check (result_reason is null or result_reason in ('LANES', 'CONCESSION')),
  constraint matches_completed_at_check check ((status = 'COMPLETED') = (completed_at is not null)),
  constraint matches_completed_winner_check check (status <> 'COMPLETED' or winner_side is not null)
);

create index matches_status_activity_idx on public.matches (status, last_activity_at);

create trigger matches_set_activity
  before update on public.matches
  for each row execute function public.set_match_activity();

create table public.match_players (
  match_id uuid not null references public.matches (id) on delete cascade,
  player_id uuid not null references auth.users (id) on delete cascade,
  faction text not null,
  -- Validated deck snapshot (card IDs only): { deckId, name, faction, cardIds, rulesVersion, contentVersion }
  deck_snapshot jsonb not null,
  participation_status text not null default 'ACTIVE',
  acknowledged_revision integer not null default 0,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (match_id, player_id),
  constraint match_players_faction_check check (faction in ('GUARDIAN', 'SHADOW')),
  constraint match_players_faction_seat_key unique (match_id, faction),
  constraint match_players_status_check check (participation_status in ('ACTIVE', 'LEFT', 'COMPLETED', 'ABANDONED')),
  constraint match_players_ack_revision_check check (acknowledged_revision >= 0),
  constraint match_players_deck_snapshot_check check (
    jsonb_typeof(deck_snapshot) = 'object'
    and deck_snapshot ->> 'faction' = faction
    and jsonb_typeof(deck_snapshot -> 'cardIds') = 'array'
    and jsonb_array_length(deck_snapshot -> 'cardIds') = 12
  )
);

create index match_players_player_idx on public.match_players (player_id, joined_at desc);

/* ------------------------------------------------------------------ */
/* match_private_state — authoritative hidden state, server only       */
/* ------------------------------------------------------------------ */

-- Keeps the narrow randomisation projection in sync with the authoritative state JSON.
create or replace function public.sync_match_rng_state()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.rng_state = jsonb_build_object('seed', new.state -> 'seed', 'rngState', new.state -> 'rngState');
  return new;
end;
$$;

create table public.match_private_state (
  match_id uuid primary key references public.matches (id) on delete cascade,
  -- Full authoritative Combat V3.1 MatchState: hidden deck orders, hands, queues,
  -- unrevealed location identities, pending plays, seed and resolution cursor.
  state jsonb not null,
  -- Projection { seed, rngState } populated by trigger; never written by clients.
  rng_state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint match_private_state_object_check check (jsonb_typeof(state) = 'object'),
  constraint match_private_state_rng_check check (jsonb_typeof(rng_state) = 'object')
);

create trigger match_private_state_sync_rng
  before insert or update on public.match_private_state
  for each row execute function public.sync_match_rng_state();

create trigger match_private_state_set_updated_at
  before update on public.match_private_state
  for each row execute function public.set_updated_at();

/* ------------------------------------------------------------------ */
/* match_turn_submissions                                              */
/* ------------------------------------------------------------------ */

create table public.match_turn_submissions (
  match_id uuid not null,
  player_id uuid not null,
  turn_number smallint not null,
  submitted_actions jsonb not null default '[]'::jsonb,
  locked boolean not null default false,
  command_id uuid not null,
  submitted_at timestamptz not null default now(),
  locked_at timestamptz,
  primary key (match_id, player_id, turn_number),
  constraint match_turn_submissions_player_fk foreign key (match_id, player_id)
    references public.match_players (match_id, player_id) on delete cascade,
  constraint match_turn_submissions_turn_check check (turn_number between 1 and 6),
  constraint match_turn_submissions_actions_check check (jsonb_typeof(submitted_actions) = 'array'),
  constraint match_turn_submissions_locked_at_check check ((locked = true) = (locked_at is not null)),
  constraint match_turn_submissions_command_id_key unique (command_id)
);

create index match_turn_submissions_turn_idx on public.match_turn_submissions (match_id, turn_number, locked);

/* ------------------------------------------------------------------ */
/* match_events                                                        */
/* ------------------------------------------------------------------ */

create table public.match_events (
  match_id uuid not null references public.matches (id) on delete cascade,
  sequence integer not null,
  turn_number smallint not null,
  -- PUBLIC, or the single faction (side) allowed to read a private event.
  visibility text not null default 'PUBLIC',
  state_revision integer not null default 0,
  event_type text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key (match_id, sequence),
  constraint match_events_sequence_check check (sequence >= 1),
  constraint match_events_turn_check check (turn_number between 1 and 6),
  constraint match_events_visibility_check check (visibility in ('PUBLIC', 'GUARDIAN', 'SHADOW')),
  constraint match_events_revision_check check (state_revision >= 0),
  constraint match_events_payload_check check (jsonb_typeof(payload) = 'object')
);

create index match_events_turn_idx on public.match_events (match_id, turn_number);
create index match_events_created_idx on public.match_events (created_at);

/* ------------------------------------------------------------------ */
/* private_rooms                                                       */
/* ------------------------------------------------------------------ */

create table public.private_rooms (
  code text primary key,
  host_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'OPEN',
  expires_at timestamptz not null,
  match_id uuid unique references public.matches (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 6 characters, unambiguous alphabet (no 0/O/1/I).
  constraint private_rooms_code_format check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  constraint private_rooms_status_check check (status in ('OPEN', 'MATCHED', 'CLOSED', 'EXPIRED')),
  constraint private_rooms_expiry_check check (expires_at > created_at),
  constraint private_rooms_match_check check ((status = 'MATCHED') = (match_id is not null))
);

create index private_rooms_open_idx on public.private_rooms (expires_at) where status = 'OPEN';
create index private_rooms_host_idx on public.private_rooms (host_id);

create trigger private_rooms_set_updated_at
  before update on public.private_rooms
  for each row execute function public.set_updated_at();

/* ------------------------------------------------------------------ */
/* matchmaking_queue                                                   */
/* ------------------------------------------------------------------ */

create table public.matchmaking_queue (
  player_id uuid primary key references auth.users (id) on delete cascade,
  preferred_faction text not null,
  deck_id uuid not null references public.player_decks (id) on delete cascade,
  queued_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '90 seconds'),
  constraint matchmaking_queue_faction_check check (preferred_faction in ('GUARDIAN', 'SHADOW')),
  constraint matchmaking_queue_expiry_check check (expires_at > queued_at)
);

create index matchmaking_queue_lookup_idx on public.matchmaking_queue (preferred_faction, queued_at);

/* ------------------------------------------------------------------ */
/* online_settings — kill switch and free-tier limits                  */
/* ------------------------------------------------------------------ */

create table public.online_settings (
  id smallint primary key default 1,
  online_enabled boolean not null default true,
  matchmaking_enabled boolean not null default true,
  private_rooms_enabled boolean not null default true,
  max_concurrent_matches_per_player smallint not null default 1,
  max_active_matches integer not null default 200,
  planning_seconds smallint not null default 45,
  presentation_seconds smallint not null default 10,
  room_ttl_minutes smallint not null default 15,
  queue_ttl_seconds smallint not null default 90,
  event_retention_days smallint not null default 14,
  idle_abandon_hours smallint not null default 24,
  updated_at timestamptz not null default now(),
  constraint online_settings_singleton check (id = 1),
  constraint online_settings_limits_check check (
    max_concurrent_matches_per_player between 1 and 10
    and max_active_matches between 0 and 10000
    and planning_seconds between 15 and 120
    and presentation_seconds between 3 and 60
    and room_ttl_minutes between 1 and 120
    and queue_ttl_seconds between 30 and 600
    and event_retention_days between 1 and 90
    and idle_abandon_hours between 1 and 168
  )
);

insert into public.online_settings (id) values (1) on conflict (id) do nothing;

create trigger online_settings_set_updated_at
  before update on public.online_settings
  for each row execute function public.set_updated_at();

/* ------------------------------------------------------------------ */
/* Derived player statistics (read-only view over verified matches)    */
/* ------------------------------------------------------------------ */

-- Statistics are derived from verified, server-completed match rows.
-- The view intentionally exposes aggregate counters only (no deck lists, emails or raw state).
create or replace view public.player_stats
with (security_invoker = false) as
select
  mp.player_id,
  (count(*) filter (where m.status = 'COMPLETED'))::integer as completed_matches,
  (count(*) filter (where m.status = 'COMPLETED' and m.winner_side = mp.faction))::integer as wins,
  (count(*) filter (where m.status = 'COMPLETED' and m.winner_side in ('GUARDIAN', 'SHADOW') and m.winner_side <> mp.faction))::integer as losses,
  (count(*) filter (where m.status = 'COMPLETED' and m.winner_side = 'DRAW'))::integer as draws,
  (count(*) filter (where m.status = 'ABANDONED'))::integer as abandoned_matches,
  max(m.completed_at) as last_completed_at
from public.match_players mp
join public.matches m on m.id = mp.match_id
group by mp.player_id;

/* ------------------------------------------------------------------ */
/* Trusted maintenance (service_role only; see security migration)     */
/* ------------------------------------------------------------------ */

create or replace function public.run_multiplayer_maintenance(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_retention_days integer := 14;
  v_idle_hours integer := 24;
  v_rooms_expired integer := 0;
  v_rooms_deleted integer := 0;
  v_queue_removed integer := 0;
  v_matches_abandoned integer := 0;
  v_events_pruned integer := 0;
begin
  select s.event_retention_days, s.idle_abandon_hours
    into v_retention_days, v_idle_hours
    from public.online_settings s
    where s.id = 1;
  v_retention_days := coalesce(v_retention_days, 14);
  v_idle_hours := coalesce(v_idle_hours, 24);

  update public.private_rooms pr
    set status = 'EXPIRED'
    where pr.status = 'OPEN'
      and pr.expires_at <= p_now;
  get diagnostics v_rooms_expired = row_count;

  delete from public.private_rooms pr
    where pr.status in ('CLOSED', 'EXPIRED')
      and pr.expires_at <= p_now - interval '1 day';
  get diagnostics v_rooms_deleted = row_count;

  delete from public.matchmaking_queue q
    where q.expires_at <= p_now;
  get diagnostics v_queue_removed = row_count;

  update public.matches m
    set status = 'ABANDONED'
    where m.status in ('WAITING_FOR_PLAYERS', 'PLANNING', 'RESOLVING', 'PRESENTATION')
      and m.last_activity_at <= p_now - make_interval(hours => v_idle_hours);
  get diagnostics v_matches_abandoned = row_count;

  update public.match_players mp
    set participation_status = 'ABANDONED'
    from public.matches m
    where mp.match_id = m.id
      and m.status = 'ABANDONED'
      and mp.participation_status = 'ACTIVE';

  delete from public.match_events me
    using public.matches m
    where me.match_id = m.id
      and m.status in ('COMPLETED', 'ABANDONED')
      and coalesce(m.completed_at, m.last_activity_at) <= p_now - make_interval(days => v_retention_days);
  get diagnostics v_events_pruned = row_count;

  return jsonb_build_object(
    'roomsExpired', v_rooms_expired,
    'roomsDeleted', v_rooms_deleted,
    'queueRemoved', v_queue_removed,
    'matchesAbandoned', v_matches_abandoned,
    'eventsPruned', v_events_pruned
  );
end;
$$;
