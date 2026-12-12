-- Every minute pg_cron POSTs to the API's /jobs/sweep (reminders, SOS escalation, week advance).
-- This also keeps the Render instance awake. There is no Redis and no queue.
--
-- The API URL and the shared secret live in Supabase Vault, written by `npm run db:vault`
-- (also run by `npm run db:seed`):
--   janani_api_base_url  = PUBLIC_API_BASE_URL
--   janani_jobs_secret   = JOBS_SECRET
-- Until the URL is a public https address (tunnel or Render), the sweep does nothing.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function private.run_sweep() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text;
  secret text;
  request_id bigint;
begin
  select decrypted_secret into base from vault.decrypted_secrets where name = 'janani_api_base_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'janani_jobs_secret';

  if base is null or secret is null or base !~* '^https://' or base ~* '://(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.)' then
    return null;
  end if;

  select net.http_post(
    url := rtrim(base, '/') || '/jobs/sweep',
    headers := jsonb_build_object('content-type', 'application/json', 'x-jobs-secret', secret),
    body := jsonb_build_object('at', now()),
    timeout_milliseconds := 8000
  ) into request_id;
  return request_id;
end $$;

revoke all on function private.run_sweep() from public, anon, authenticated;

select cron.schedule('janani-sweep', '* * * * *', 'select private.run_sweep()');
