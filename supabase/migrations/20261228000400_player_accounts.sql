-- Tin Elaka — Phase 9B accounts, profiles, stats and cloud deck sync
-- Additive migration on top of the Phase 9A schema/security migrations.
-- Clients keep SELECT-only access to profiles/player_decks and write through
-- security-definer RPCs that derive ownership from auth.uid().

/* ------------------------------------------------------------------ */
/* Profiles: onboarding flag, avatar shape, owner-only RPC updates      */
/* ------------------------------------------------------------------ */

alter table public.profiles
  add column onboarding_completed_at timestamptz;

alter table public.profiles
  add constraint profiles_avatar_asset_format
  check (avatar_asset_id is null or avatar_asset_id ~ '^TE-[0-9]{3}$');

-- Clients may read public profiles but can no longer write columns directly.
revoke insert, update, delete on table public.profiles from anon, authenticated;
grant select on table public.profiles to anon, authenticated;

-- Creates the caller's profile if the auth trigger has not already done so.
-- Idempotent; never exposes or copies the user's email address.
create or replace function public.ensure_profile()
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_base text;
  v_candidate text;
  v_suffix integer := 0;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select p.* into v_profile from public.profiles p where p.user_id = v_uid;
  if found then
    return v_profile;
  end if;

  v_base := 'player_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  v_candidate := v_base;
  while exists (select 1 from public.profiles p where lower(p.username) = lower(v_candidate)) loop
    v_suffix := v_suffix + 1;
    v_candidate := substr(v_base, 1, 13) || '_' || v_suffix::text;
  end loop;

  begin
    insert into public.profiles (user_id, username, display_name)
    values (v_uid, v_candidate, 'Player ' || substr(v_candidate, 8, 6))
    returning * into v_profile;
  exception when unique_violation then
    -- A concurrent ensure/trigger call created the row first.
    select p.* into v_profile from public.profiles p where p.user_id = v_uid;
    if not found then
      raise;
    end if;
  end;

  return v_profile;
end;
$$;

-- Saves only caller-owned, whitelisted profile fields. Username conflicts raise
-- unique_violation (23505) so concurrent claims are resolved by the unique index.
create or replace function public.update_my_profile(
  p_username text,
  p_display_name text,
  p_avatar_asset_id text,
  p_preferred_faction text,
  p_complete_onboarding boolean default true
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_username text := btrim(coalesce(p_username, ''));
  v_display text := btrim(coalesce(p_display_name, ''));
  v_avatar text := nullif(btrim(coalesce(p_avatar_asset_id, '')), '');
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if v_username !~ '^[A-Za-z0-9_]{3,20}$' then
    raise exception 'invalid username' using errcode = '22023';
  end if;
  if char_length(v_display) < 1 or char_length(v_display) > 32 then
    raise exception 'invalid display name' using errcode = '22023';
  end if;
  if p_preferred_faction is null or p_preferred_faction not in ('GUARDIAN', 'SHADOW') then
    raise exception 'invalid preferred faction' using errcode = '22023';
  end if;
  if v_avatar is not null and v_avatar !~ '^TE-[0-9]{3}$' then
    raise exception 'invalid avatar asset' using errcode = '22023';
  end if;

  perform public.ensure_profile();

  update public.profiles p
     set username = v_username,
         display_name = v_display,
         avatar_asset_id = v_avatar,
         preferred_faction = p_preferred_faction,
         onboarding_completed_at = case
           when p_complete_onboarding then coalesce(p.onboarding_completed_at, now())
           else p.onboarding_completed_at
         end
   where p.user_id = v_uid
   returning p.* into v_profile;

  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
  return v_profile;
end;
$$;

/* ------------------------------------------------------------------ */
/* Cloud decks: revision checks and idempotent local import            */
/* ------------------------------------------------------------------ */

alter table public.player_decks
  add column revision integer not null default 1;

alter table public.player_decks
  add constraint player_decks_revision_check check (revision >= 1);

-- Stable local deck identifier for idempotent one-time import.
alter table public.player_decks
  add column source_local_id text;

alter table public.player_decks
  add constraint player_decks_source_local_id_length
  check (source_local_id is null or char_length(source_local_id) between 1 and 128);

create unique index player_decks_owner_source_idx
  on public.player_decks (owner_id, source_local_id)
  where source_local_id is not null;

-- Cloud deck writes go through revision-checked RPCs, never direct table writes.
revoke insert, update, delete on table public.player_decks from anon, authenticated;

-- Creates a deck owned by auth.uid().
--   * p_source_local_id makes local-deck import idempotent per owner.
--   * p_id makes a new cloud deck retry-safe after an interrupted response.
--   * A name clash appends " (2)", " (3)"... instead of overwriting a cloud deck.
create or replace function public.create_player_deck(
  p_id uuid,
  p_name text,
  p_faction text,
  p_card_ids text[],
  p_source_local_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_source text := nullif(btrim(coalesce(p_source_local_id, '')), '');
  v_existing public.player_decks;
  v_row public.player_decks;
  v_base text;
  v_candidate text;
  v_suffix integer := 1;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_id is null then
    raise exception 'deck id required' using errcode = '22023';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 48 then
    raise exception 'invalid deck name' using errcode = '22023';
  end if;
  if p_faction is null or p_faction not in ('GUARDIAN', 'SHADOW') then
    raise exception 'invalid faction' using errcode = '22023';
  end if;
  if p_card_ids is null
     or cardinality(p_card_ids) <> 12
     or exists (select 1 from unnest(p_card_ids) c where c is null or c !~ '^TE-[0-9]{3}$')
     or (select count(distinct c) from unnest(p_card_ids) c) <> 12 then
    raise exception 'invalid deck cards' using errcode = '22023';
  end if;
  if v_source is not null and char_length(v_source) > 128 then
    raise exception 'invalid source id' using errcode = '22023';
  end if;

  if v_source is not null then
    select d.* into v_existing
      from public.player_decks d
     where d.owner_id = v_uid and d.source_local_id = v_source
     limit 1;
    if found then
      return jsonb_build_object('status', 'EXISTS', 'deck', to_jsonb(v_existing));
    end if;
  end if;

  select d.* into v_existing from public.player_decks d where d.id = p_id;
  if found then
    if v_existing.owner_id = v_uid then
      return jsonb_build_object('status', 'EXISTS', 'deck', to_jsonb(v_existing));
    end if;
    return jsonb_build_object('status', 'ERROR', 'error', 'ID_CONFLICT');
  end if;

  v_base := v_name;
  v_candidate := v_base;
  loop
    begin
      insert into public.player_decks (id, owner_id, name, faction, card_ids, source_local_id)
      values (p_id, v_uid, v_candidate, p_faction, p_card_ids, v_source)
      returning * into v_row;
      return jsonb_build_object('status', 'CREATED', 'deck', to_jsonb(v_row));
    exception when unique_violation then
      select d.* into v_existing
        from public.player_decks d
       where d.id = p_id
          or (v_source is not null and d.owner_id = v_uid and d.source_local_id = v_source)
       limit 1;
      if found then
        if v_existing.owner_id = v_uid then
          return jsonb_build_object('status', 'EXISTS', 'deck', to_jsonb(v_existing));
        end if;
        return jsonb_build_object('status', 'ERROR', 'error', 'ID_CONFLICT');
      end if;
      if v_suffix > 9 then
        return jsonb_build_object('status', 'ERROR', 'error', 'NAME_CONFLICT');
      end if;
      v_suffix := v_suffix + 1;
      v_candidate := v_base || ' (' || v_suffix::text || ')';
      if char_length(v_candidate) > 48 then
        v_candidate := substr(v_base, 1, 48 - char_length(' (' || v_suffix::text || ')'))
          || ' (' || v_suffix::text || ')';
      end if;
    end;
  end loop;
end;
$$;

-- Saves an owned deck only when the caller's expected revision still matches.
-- Returns SAVED, CONFLICT (with the latest deck), NAME_CONFLICT, FACTION_MISMATCH or NOT_FOUND.
create or replace function public.save_player_deck(
  p_id uuid,
  p_name text,
  p_faction text,
  p_card_ids text[],
  p_expected_revision integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_current public.player_decks;
  v_row public.player_decks;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_id is null then
    raise exception 'deck id required' using errcode = '22023';
  end if;
  if p_expected_revision is null or p_expected_revision < 1 then
    raise exception 'invalid revision' using errcode = '22023';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 48 then
    raise exception 'invalid deck name' using errcode = '22023';
  end if;
  if p_faction is null or p_faction not in ('GUARDIAN', 'SHADOW') then
    raise exception 'invalid faction' using errcode = '22023';
  end if;
  if p_card_ids is null
     or cardinality(p_card_ids) <> 12
     or exists (select 1 from unnest(p_card_ids) c where c is null or c !~ '^TE-[0-9]{3}$')
     or (select count(distinct c) from unnest(p_card_ids) c) <> 12 then
    raise exception 'invalid deck cards' using errcode = '22023';
  end if;

  select d.* into v_current
    from public.player_decks d
   where d.id = p_id and d.owner_id = v_uid
   for update;
  if not found then
    return jsonb_build_object('status', 'NOT_FOUND');
  end if;
  if v_current.faction <> p_faction then
    return jsonb_build_object('status', 'FACTION_MISMATCH');
  end if;
  if v_current.revision <> p_expected_revision then
    return jsonb_build_object('status', 'CONFLICT', 'deck', to_jsonb(v_current));
  end if;

  begin
    update public.player_decks d
       set name = v_name,
           card_ids = p_card_ids,
           revision = d.revision + 1
     where d.id = p_id and d.owner_id = v_uid
     returning * into v_row;
  exception when unique_violation then
    return jsonb_build_object('status', 'NAME_CONFLICT');
  end;
  if not found then
    return jsonb_build_object('status', 'NOT_FOUND');
  end if;
  return jsonb_build_object('status', 'SAVED', 'deck', to_jsonb(v_row));
end;
$$;

-- Deletes an owned deck only when the caller's expected revision still matches.
create or replace function public.delete_player_deck(
  p_id uuid,
  p_expected_revision integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_current public.player_decks;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_id is null then
    raise exception 'deck id required' using errcode = '22023';
  end if;
  if p_expected_revision is null or p_expected_revision < 1 then
    raise exception 'invalid revision' using errcode = '22023';
  end if;

  select d.* into v_current
    from public.player_decks d
   where d.id = p_id and d.owner_id = v_uid
   for update;
  if not found then
    return jsonb_build_object('status', 'NOT_FOUND');
  end if;
  if v_current.revision <> p_expected_revision then
    return jsonb_build_object('status', 'CONFLICT', 'deck', to_jsonb(v_current));
  end if;

  delete from public.player_decks d where d.id = p_id and d.owner_id = v_uid;
  return jsonb_build_object('status', 'DELETED');
end;
$$;

/* ------------------------------------------------------------------ */
/* Statistics: own verified multiplayer record only                    */
/* ------------------------------------------------------------------ */

-- The Phase 9A view aggregates every player without per-caller filtering.
-- Revoke broad view access and expose only the caller's own aggregate row.
revoke all on table public.player_stats from anon, authenticated;
grant select on table public.player_stats to service_role;

create or replace function public.get_my_player_stats()
returns table (
  completed_matches integer,
  wins integer,
  losses integer,
  draws integer,
  abandoned_matches integer,
  last_completed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (count(*) filter (where m.status = 'COMPLETED'))::integer as completed_matches,
    (count(*) filter (where m.status = 'COMPLETED' and m.winner_side = mp.faction))::integer as wins,
    (count(*) filter (
      where m.status = 'COMPLETED'
        and m.winner_side in ('GUARDIAN', 'SHADOW')
        and m.winner_side <> mp.faction
    ))::integer as losses,
    (count(*) filter (where m.status = 'COMPLETED' and m.winner_side = 'DRAW'))::integer as draws,
    (count(*) filter (where m.status = 'ABANDONED'))::integer as abandoned_matches,
    max(m.completed_at) as last_completed_at
  from public.match_players mp
  join public.matches m on m.id = mp.match_id
  where mp.player_id = auth.uid();
$$;

/* ------------------------------------------------------------------ */
/* Function privileges                                                 */
/* ------------------------------------------------------------------ */

revoke all on function public.ensure_profile() from public, anon, authenticated;
grant execute on function public.ensure_profile() to authenticated, service_role;

revoke all on function public.update_my_profile(text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.update_my_profile(text, text, text, text, boolean) to authenticated, service_role;

revoke all on function public.create_player_deck(uuid, text, text, text[], text) from public, anon, authenticated;
grant execute on function public.create_player_deck(uuid, text, text, text[], text) to authenticated, service_role;

revoke all on function public.save_player_deck(uuid, text, text, text[], integer) from public, anon, authenticated;
grant execute on function public.save_player_deck(uuid, text, text, text[], integer) to authenticated, service_role;

revoke all on function public.delete_player_deck(uuid, integer) from public, anon, authenticated;
grant execute on function public.delete_player_deck(uuid, integer) to authenticated, service_role;

revoke all on function public.get_my_player_stats() from public, anon, authenticated;
grant execute on function public.get_my_player_stats() to authenticated, service_role;
