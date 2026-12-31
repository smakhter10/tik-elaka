begin;

create or replace function public.reconcile_online_deadline(p_match_id uuid,p_actor uuid default null)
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
  if game.status<>'PRESENTATION' then return '{}'::jsonb; end if;
  -- Both acknowledgements make the next turn ready. Keep the deadline as
  -- the fallback when either seat is still watching or disconnected.
  if game.presentation_deadline>at_time and (
    select count(*) from public.match_players
    where match_id=game.id and acknowledged_revision=game.state_revision
  )<2 then return '{}'::jsonb; end if;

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

commit;
