-- Run on the selected hosted project after migrations and match-api deployment.
-- Vault entries: phase9e_project_url, phase9e_gateway_key, phase9e_scheduler_token.
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if (select count(*) from vault.decrypted_secrets
      where name in ('phase9e_project_url', 'phase9e_gateway_key', 'phase9e_scheduler_token')) <> 3 then
    raise exception 'Phase 9E scheduler requires the three project Vault entries';
  end if;
end;
$$;

select cron.schedule('tin-elaka-phase9e', '30 seconds', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='phase9e_project_url')
      || '/functions/v1/match-api',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'apikey',(select decrypted_secret from vault.decrypted_secrets where name='phase9e_gateway_key'),
      'Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='phase9e_gateway_key'),
      'X-Tin-Elaka-Scheduler',(select decrypted_secret from vault.decrypted_secrets where name='phase9e_scheduler_token')),
    body := '{"operation":"deadline-sweep","request":{}}'::jsonb,
    timeout_milliseconds := 20000)
  where exists(select 1 from public.due_online_matches())
    and exists(select 1 from public.online_settings where id=1 and online_enabled);

  select public.run_multiplayer_maintenance()
  where extract(minute from statement_timestamp())::integer % 5 = 0
    and extract(second from statement_timestamp()) < 30;
$job$);
