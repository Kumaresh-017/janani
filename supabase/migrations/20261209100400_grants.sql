-- Table privileges. New Supabase projects no longer grant tables created by migrations to the
-- API roles automatically, so each grant is explicit. RLS then narrows which ROWS a role sees;
-- these grants decide which tables and COLUMNS it may touch at all.
--
-- Every new table in a later migration needs its own grants here-style (service_role gets
-- full access by default below; `authenticated` never does).

grant usage on schema public to authenticated, service_role;

-- The API (service role; bypasses RLS) gets full table access, now and for future tables.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges for role postgres in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges for role postgres in schema public grant usage, select on sequences to service_role;

-- The app (logged-in users): read what RLS allows…
grant select on
  public.state_numbers, public.facilities, public.schemes, public.week_content, public.faqs, public.safety_scripts,
  public.profiles, public.ashas, public.mothers, public.emergency_contacts, public.birth_plan, public.checkups,
  public.insurance, public.mother_schemes, public.checkins, public.visits, public.chat_messages, public.alerts,
  public.sos_events, public.location_pings, public.devices, public.event_log
to authenticated;

-- …and write only these. SOS, chat, alerts and the audit log are written by the API.
grant insert, update on public.mothers, public.birth_plan, public.checkups, public.insurance, public.mother_schemes to authenticated;
grant insert, update, delete on public.emergency_contacts, public.devices to authenticated;
grant insert on public.checkins, public.visits, public.location_pings to authenticated;
grant update (lang) on public.profiles to authenticated;
grant update (read_at) on public.chat_messages to authenticated;
grant update (ack_at, ack_by, resolved_at) on public.alerts to authenticated;
