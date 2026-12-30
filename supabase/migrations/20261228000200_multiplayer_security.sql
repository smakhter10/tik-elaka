-- Tin Elaka — Phase 9A database security
-- Deny by default: clients only receive explicit table/column grants and RLS policies.
-- Match lifecycle tables are read-only for authenticated participants; writes happen in trusted server code.

/* ------------------------------------------------------------------ */
/* Enable RLS on every application table                               */
/* ------------------------------------------------------------------ */

alter table public.profiles enable row level security;
alter table public.player_decks enable row level security;
alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.match_private_state enable row level security;
alter table public.match_turn_submissions enable row level security;
alter table public.match_events enable row level security;
alter table public.private_rooms enable row level security;
alter table public.matchmaking_queue enable row level security;
alter table public.online_settings enable row level security;

/* ------------------------------------------------------------------ */
/* Security-definer helpers with a safe empty search path              */
/* ------------------------------------------------------------------ */

create or replace function public.is_match_participant(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.match_players mp
    where mp.match_id = p_match_id
      and mp.player_id = auth.uid()
  );
$$;

create or replace function public.match_faction(p_match_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select mp.faction
  from public.match_players mp
  where mp.match_id = p_match_id
    and mp.player_id = auth.uid()
  limit 1;
$$;

-- Extracts the match UUID from a private channel topic such as "match:<uuid>"
-- (also tolerates a "realtime:" prefix used internally by Supabase Realtime).
create or replace function public.match_topic_id(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic is not null
      and lower(p_topic) ~ '(^|:)match:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then substring(lower(p_topic) from 'match:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$')::uuid
    else null
  end;
$$;

/* ------------------------------------------------------------------ */
/* profiles — public profile projection, owner-managed                 */
/* ------------------------------------------------------------------ */

create policy profiles_select_public
  on public.profiles for select
  to anon, authenticated
  using (true);

create policy profiles_insert_own
  on public.profiles for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy profiles_update_own
  on public.profiles for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy profiles_delete_own
  on public.profiles for delete
  to authenticated
  using (user_id = (select auth.uid()));

/* ------------------------------------------------------------------ */
/* player_decks — private to owner                                     */
/* ------------------------------------------------------------------ */

create policy player_decks_select_own
  on public.player_decks for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy player_decks_insert_own
  on public.player_decks for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy player_decks_update_own
  on public.player_decks for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy player_decks_delete_own
  on public.player_decks for delete
  to authenticated
  using (owner_id = (select auth.uid()));

/* ------------------------------------------------------------------ */
/* matches — participants read metadata only                           */
/* ------------------------------------------------------------------ */

create policy matches_select_participant
  on public.matches for select
  to authenticated
  using (public.is_match_participant(id));

/* ------------------------------------------------------------------ */
/* match_players — participants read seats; deck_snapshot not granted  */
/* ------------------------------------------------------------------ */

create policy match_players_select_participant
  on public.match_players for select
  to authenticated
  using (public.is_match_participant(match_id));

/* ------------------------------------------------------------------ */
/* match_private_state — no client policies (server-only)              */
/* ------------------------------------------------------------------ */

-- Deliberately no policies: authenticated and anon have no table or column grants.

/* ------------------------------------------------------------------ */
/* match_turn_submissions — a player sees only their own submission    */
/* ------------------------------------------------------------------ */

create policy match_turn_submissions_select_own
  on public.match_turn_submissions for select
  to authenticated
  using (
    player_id = (select auth.uid())
    and public.is_match_participant(match_id)
  );

/* ------------------------------------------------------------------ */
/* match_events — participants read public and their faction's events  */
/* ------------------------------------------------------------------ */

create policy match_events_select_visible
  on public.match_events for select
  to authenticated
  using (
    public.is_match_participant(match_id)
    and (
      visibility = 'PUBLIC'
      or visibility = public.match_faction(match_id)
    )
  );

/* ------------------------------------------------------------------ */
/* private_rooms — read open rooms or own rooms; writes server-only    */
/* ------------------------------------------------------------------ */

create policy private_rooms_select_open_or_own
  on public.private_rooms for select
  to authenticated
  using (
    host_id = (select auth.uid())
    or (status = 'OPEN' and expires_at > now())
  );

/* ------------------------------------------------------------------ */
/* matchmaking_queue — own row only, with an owned matching deck       */
/* ------------------------------------------------------------------ */

create policy matchmaking_queue_select_own
  on public.matchmaking_queue for select
  to authenticated
  using (player_id = (select auth.uid()));

create policy matchmaking_queue_insert_own
  on public.matchmaking_queue for insert
  to authenticated
  with check (
    player_id = (select auth.uid())
    and queued_at <= now()
    and expires_at > now()
    and expires_at <= queued_at + interval '10 minutes'
    and exists (
      select 1 from public.player_decks d
      where d.id = deck_id
        and d.owner_id = (select auth.uid())
        and d.faction = preferred_faction
    )
  );

create policy matchmaking_queue_update_own
  on public.matchmaking_queue for update
  to authenticated
  using (player_id = (select auth.uid()))
  with check (
    player_id = (select auth.uid())
    and queued_at <= now()
    and expires_at > now()
    and expires_at <= queued_at + interval '10 minutes'
    and exists (
      select 1 from public.player_decks d
      where d.id = deck_id
        and d.owner_id = (select auth.uid())
        and d.faction = preferred_faction
    )
  );

create policy matchmaking_queue_delete_own
  on public.matchmaking_queue for delete
  to authenticated
  using (player_id = (select auth.uid()));

/* ------------------------------------------------------------------ */
/* online_settings — public read for kill switch, no client writes     */
/* ------------------------------------------------------------------ */

create policy online_settings_select_public
  on public.online_settings for select
  to anon, authenticated
  using (true);

/* ------------------------------------------------------------------ */
/* Table privileges                                                    */
/* ------------------------------------------------------------------ */

revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to anon, authenticated;
grant insert (user_id, username, display_name, avatar_asset_id, preferred_faction)
  on table public.profiles to authenticated;
grant update (username, display_name, avatar_asset_id, preferred_faction)
  on table public.profiles to authenticated;
grant delete on table public.profiles to authenticated;

revoke all on table public.player_decks from anon, authenticated;
grant select, insert, update, delete on table public.player_decks to authenticated;

revoke all on table public.matches from anon, authenticated;
grant select on table public.matches to authenticated;

revoke all on table public.match_players from anon, authenticated;
-- deck_snapshot is intentionally excluded from client-visible columns.
grant select (match_id, player_id, faction, participation_status, acknowledged_revision, joined_at, last_seen_at)
  on table public.match_players to authenticated;

revoke all on table public.match_private_state from anon, authenticated;

revoke all on table public.match_turn_submissions from anon, authenticated;
grant select on table public.match_turn_submissions to authenticated;

revoke all on table public.match_events from anon, authenticated;
grant select on table public.match_events to authenticated;

revoke all on table public.private_rooms from anon, authenticated;
grant select on table public.private_rooms to authenticated;

revoke all on table public.matchmaking_queue from anon, authenticated;
grant select, insert, update, delete on table public.matchmaking_queue to authenticated;

revoke all on table public.online_settings from anon, authenticated;
grant select on table public.online_settings to anon, authenticated;

revoke all on table public.player_stats from anon, authenticated;
grant select on table public.player_stats to authenticated;

-- Trusted server code (service_role, bypassing RLS) always keeps full access,
-- independent of the project's default privileges.
grant all on table
  public.profiles,
  public.player_decks,
  public.matches,
  public.match_players,
  public.match_private_state,
  public.match_turn_submissions,
  public.match_events,
  public.private_rooms,
  public.matchmaking_queue,
  public.online_settings
  to service_role;
grant select on table public.player_stats to service_role;

/* ------------------------------------------------------------------ */
/* Function privileges                                                 */
/* ------------------------------------------------------------------ */

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.set_match_activity() from public, anon, authenticated;
revoke all on function public.sync_match_rng_state() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

revoke all on function public.is_match_participant(uuid) from public, anon, authenticated;
grant execute on function public.is_match_participant(uuid) to authenticated, service_role;

revoke all on function public.match_faction(uuid) from public, anon, authenticated;
grant execute on function public.match_faction(uuid) to authenticated, service_role;

revoke all on function public.match_topic_id(text) from public, anon, authenticated;
grant execute on function public.match_topic_id(text) to authenticated, service_role;

revoke all on function public.run_multiplayer_maintenance(timestamptz) from public, anon, authenticated;
grant execute on function public.run_multiplayer_maintenance(timestamptz) to service_role;
