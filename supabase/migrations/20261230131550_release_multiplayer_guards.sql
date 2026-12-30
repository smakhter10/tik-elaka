begin;

alter table public.online_settings add column admissions_enabled boolean not null default true;
alter table public.private_room_limits drop constraint private_room_limits_action_check;
alter table public.private_room_limits add constraint private_room_limits_action_check
  check (action in ('create', 'join', 'queue_join'));

create function public.take_queue_admission(p_actor uuid)
returns boolean language plpgsql set search_path='' as $$
declare
  at_time timestamptz := clock_timestamp();
  used integer;
begin
  insert into public.private_room_limits as budget(player_id,action,window_start,attempts)
  values(p_actor,'queue_join',at_time,1)
  on conflict(player_id,action) do update set
    window_start=case when budget.window_start <= at_time-interval '1 minute' then at_time else budget.window_start end,
    attempts=case when budget.window_start <= at_time-interval '1 minute' then 1 else least(budget.attempts+1,100) end
  returning budget.attempts into used;
  return used <= 16;
end;
$$;
revoke all on function public.take_queue_admission(uuid) from public,anon,authenticated;
grant execute on function public.take_queue_admission(uuid) to service_role;

-- Apply the same admission switch to all transactional entry paths. This
-- deliberately leaves active match sync, turn locks, concede and Cron alone.
create function public.enforce_new_online_admission()
returns trigger language plpgsql set search_path='' as $$
begin
  if not coalesce((select online_enabled and admissions_enabled from public.online_settings where id=1),false) then
    raise exception 'Online admission is paused' using errcode='P9101';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_new_online_admission() from public,anon,authenticated;
create trigger release_room_admission before insert on public.private_rooms
  for each row execute function public.enforce_new_online_admission();
create trigger release_room_guest_admission before update of guest_id on public.private_rooms
  for each row when (new.guest_id is not null and new.guest_id is distinct from old.guest_id)
  execute function public.enforce_new_online_admission();
create trigger release_queue_admission before insert or update of deck_id,preferred_faction on public.matchmaking_queue
  for each row execute function public.enforce_new_online_admission();
create trigger release_match_admission before insert on public.matches
  for each row execute function public.enforce_new_online_admission();

create index matches_planning_due_idx on public.matches(planning_deadline) where timed and status='PLANNING';
create index matches_presentation_due_idx on public.matches(presentation_deadline) where timed and status='PRESENTATION';
create index matches_resolution_due_idx on public.matches(resolution_lease_expires_at) where timed and status='RESOLVING';

commit;
