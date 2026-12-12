-- Atomic merge of SOS channel entries. The fan-out, the every-minute escalation sweep and
-- Twilio status callbacks all write sos_events.channels concurrently. A read-modify-write in
-- JS loses updates when two writers overlap, so merge inside the database instead:
-- `channels || p_add` is a shallow jsonb merge (same semantics as the old JS object spread,
-- since channel keys are flat), applied as one statement.
create or replace function public.sos_merge_channels(p_id uuid, p_add jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.sos_events
     set channels = coalesce(channels, '{}'::jsonb) || p_add
   where id = p_id;
$$;

-- Only the API (service_role) calls this; never mothers or ASHAs directly.
revoke all on function public.sos_merge_channels(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.sos_merge_channels(uuid, jsonb) to service_role;
