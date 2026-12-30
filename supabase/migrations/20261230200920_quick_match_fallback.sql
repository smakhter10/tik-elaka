begin;

-- These seats have no sign-in identity, email or password. The banned Auth
-- records satisfy the existing participant and result foreign keys.
create table public.quick_match_opponents (
  player_id uuid primary key references auth.users(id) on delete restrict
);
alter table public.quick_match_opponents enable row level security;
revoke all on public.quick_match_opponents from public, anon, authenticated;
grant select on public.quick_match_opponents to service_role;

do $$
declare
  persona record;
  reserved_id uuid;
  handle text;
  suffix integer;
begin
  for persona in select * from (values
    (1, 'Nusrat Jahan', 'NusratJahan'), (2, 'Tanvir Hasan', 'TanvirHasan'),
    (3, 'Afsana Rahman', 'AfsanaRahman'), (4, 'Rafi Ahmed', 'RafiAhmed'),
    (5, 'Tasnim Akter', 'TasnimAkter'), (6, 'Mahin Chowdhury', 'MahinChowdhury'),
    (7, 'Nabila Sultana', 'NabilaSultana'), (8, 'Sakib Hossain', 'SakibHossain'),
    (9, 'Fariha Karim', 'FarihaKarim'), (10, 'Nayeem Islam', 'NayeemIslam'),
    (11, 'Ishrat Binte Kabir', 'IshratKabir'), (12, 'Arif Mahmud', 'ArifMahmud')
  ) as entries(number, display_name, username) loop
    reserved_id := ('14952d8e-8ccd-4fbd-b63f-' || lpad(persona.number::text, 12, '0'))::uuid;
    insert into auth.users(id, aud, role, banned_until, raw_app_meta_data, created_at, updated_at)
      values(reserved_id, 'authenticated', 'authenticated', 'infinity', '{"tin_elaka_internal":true}', now(), now());
    insert into public.quick_match_opponents values(reserved_id);
    handle := persona.username;
    suffix := 0;
    while exists(select 1 from public.profiles where lower(username)=lower(handle)) loop
      suffix := suffix + 1;
      handle := persona.username || '_' || suffix::text;
    end loop;
    update public.profiles set username=handle, display_name=persona.display_name
      where user_id=reserved_id;
  end loop;
end;
$$;

-- Eligibility is checked twice. The final check runs under the existing
-- matchmaking lock so a human pairing, cancel or deck edit can win the race.
create function public.quick_match_fallback(p_actor uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('matchId', mine.ticket, 'opponentId', opponent.player_id)
  from public.matchmaking_queue mine
  cross join public.online_settings settings
  cross join lateral (
    select p.player_id from public.quick_match_opponents p
    order by hashtextextended(mine.ticket::text || p.player_id::text, 0) limit 1
  ) opponent
  where settings.id=1 and settings.online_enabled and settings.matchmaking_enabled and settings.admissions_enabled
    and mine.player_id=p_actor and mine.expires_at>statement_timestamp()
    and mine.queued_at<=statement_timestamp()-interval '12 seconds'
    and public.queue_deck_current(mine)
    and not exists(select 1 from public.first_queue_seats(statement_timestamp()) other
      where other.preferred_faction<>mine.preferred_faction)
$$;

create function public.start_quick_match_fallback(p_actor uuid, p_match_id uuid, p_opponent uuid,
  p_rules_version text, p_content_version text, p_guardian_deck jsonb, p_shadow_deck jsonb,
  p_state jsonb, p_events jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  settings public.online_settings;
  mine public.matchmaking_queue;
  paired jsonb;
  human_deck jsonb;
  opponent_deck jsonb;
  opponent_faction text;
  result jsonb;
begin
  perform pg_advisory_xact_lock(195314518,9);
  select * into settings from public.online_settings where id=1;
  if not coalesce(settings.online_enabled and settings.matchmaking_enabled,false) then
    return jsonb_build_object('error','ONLINE_DISABLED');
  end if;
  if not settings.admissions_enabled then return jsonb_build_object('error','MAINTENANCE'); end if;
  if exists(select 1 from public.matches where id=p_match_id) or exists(
    select 1 from public.match_players mp join public.matches m on m.id=mp.match_id
    where mp.player_id=p_actor and m.status in ('WAITING_FOR_PLAYERS','PLANNING','RESOLVING','PRESENTATION')) then
    return jsonb_build_object('error','QUEUE_CHANGED');
  end if;
  if (select count(*) from public.matches where status in ('WAITING_FOR_PLAYERS','PLANNING','RESOLVING','PRESENTATION'))
     >=settings.max_active_matches then return jsonb_build_object('error','BUSY'); end if;
  paired := public.quick_match_fallback(p_actor);
  if (paired->>'matchId')::uuid is distinct from p_match_id
     or (paired->>'opponentId')::uuid is distinct from p_opponent then
    return jsonb_build_object('error','QUEUE_CHANGED');
  end if;
  select * into strict mine from public.matchmaking_queue where player_id=p_actor and ticket=p_match_id;
  if not exists(select 1 from public.profiles where user_id=p_actor and onboarding_completed_at is not null)
    or exists(select 1 from public.private_rooms where p_actor in (host_id,guest_id) and status='OPEN'
      and expires_at>clock_timestamp()) then return jsonb_build_object('error','QUEUE_CHANGED'); end if;
  if mine.preferred_faction='GUARDIAN' then
    human_deck:=p_guardian_deck; opponent_deck:=p_shadow_deck; opponent_faction:='SHADOW';
  else
    human_deck:=p_shadow_deck; opponent_deck:=p_guardian_deck; opponent_faction:='GUARDIAN';
  end if;
  if (human_deck->>'deckId')::uuid is distinct from mine.deck_id
     or (opponent_deck->>'deckId') is distinct from
       (case when opponent_faction='GUARDIAN' then '00000000-0000-4000-8000-000000000001'
        else '00000000-0000-4000-8000-000000000002' end) then
    return jsonb_build_object('error','DECK_CHANGED');
  end if;
  if mine.deck_revision is not null then
    perform 1 from public.player_decks d where d.id=mine.deck_id and d.owner_id=p_actor
      and d.revision=mine.deck_revision and d.faction=mine.preferred_faction
      and d.name=human_deck->>'name' and to_jsonb(d.card_ids)=human_deck->'cardIds' for share;
    if not found then return jsonb_build_object('error','DECK_CHANGED'); end if;
  end if;
  result:=public.create_authoritative_match(p_match_id,p_rules_version,p_content_version,'MATCHMAKING',
    case when mine.preferred_faction='GUARDIAN' then p_actor else p_opponent end,
    case when mine.preferred_faction='SHADOW' then p_actor else p_opponent end,
    p_guardian_deck,p_shadow_deck,p_state,p_events,null);
  if result->>'status'='CREATED' then
    delete from public.matchmaking_queue where player_id=p_actor;
    perform realtime.send('{}'::jsonb,'queue_sync','queue:'||p_actor::text,true);
  end if;
  return result;
end;
$$;

revoke all on function public.quick_match_fallback(uuid),
  public.start_quick_match_fallback(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.quick_match_fallback(uuid),
  public.start_quick_match_fallback(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,jsonb) to service_role;

create or replace function public.record_online_submission() returns trigger language plpgsql set search_path='' as $$
begin
  update public.match_players set missed_turns=case when new.automatic_pass and not exists(
    select 1 from public.quick_match_opponents where player_id=new.player_id) then missed_turns+1 else 0 end
    where match_id=new.match_id and player_id=new.player_id;
  return new;
end;
$$;

commit;
