begin;

create function public.get_my_online_activity()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.match_players mp
    join public.matches m on m.id = mp.match_id
    where mp.player_id = (select auth.uid())
      and m.status in ('WAITING_FOR_PLAYERS','PLANNING','RESOLVING','PRESENTATION')
  );
$$;
revoke all on function public.get_my_online_activity() from public,anon,authenticated;
grant execute on function public.get_my_online_activity() to authenticated;

create function public.get_my_recent_online_matches()
returns table (
  match_id uuid, faction text, match_type text, winner_side text, result_reason text,
  completed_at timestamptz, opponent_username text, opponent_avatar text, lane_scores jsonb
) language sql stable security definer set search_path = '' as $$
  select recent.id, recent.faction, recent.match_type, recent.winner_side, recent.result_reason,
    recent.completed_at, p.username, p.avatar_asset_id,
    case when jsonb_typeof(recent.result->'lanes') = 'array' then
      (select jsonb_agg(jsonb_build_object('lane', item->'lane',
        'guardianScore', item->'guardianScore', 'shadowScore', item->'shadowScore') order by item->'lane')
        from jsonb_array_elements(recent.result->'lanes') item)
    end
  from (
    select m.id, own.faction,m.match_type,m.winner_side,m.result_reason,m.completed_at,m.result
    from public.match_players own join public.matches m on m.id=own.match_id
    where own.player_id=(select auth.uid()) and m.status='COMPLETED'
    order by m.completed_at desc,m.id desc limit 10
  ) recent
  left join public.match_players opponent on opponent.match_id=recent.id and opponent.faction<>recent.faction
  left join public.profiles p on p.user_id=opponent.player_id
  order by recent.completed_at desc,recent.id desc;
$$;
revoke all on function public.get_my_recent_online_matches() from public,anon,authenticated;
grant execute on function public.get_my_recent_online_matches() to authenticated;

commit;
