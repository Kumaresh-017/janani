-- Who can see and change what (architecture.md §7, §10).
--   * A mother sees only her own rows; an ASHA sees only the mothers assigned to her.
--   * The ASHA role comes from the seeded allow-list (public.ashas), never from the app.
--   * Writes that need orchestration (SOS, chat, alerts, invites, event_log) go through the
--     API with the service role, which bypasses RLS. The app writes only what is safe to.

-- ── Identity helpers (SECURITY DEFINER: they read past RLS, so policies don't recurse) ──

create or replace function private.my_asha_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select a.id from public.ashas a where a.user_id = (select auth.uid()) and a.active
$$;

create or replace function private.my_mother_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.id from public.mothers m where m.user_id = (select auth.uid())
$$;

-- Mothers the caller may see: herself, or the ones assigned to the calling ASHA.
create or replace function private.accessible_mother_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.id
  from public.mothers m
  where m.user_id = (select auth.uid())
     or (m.asha_id is not null and m.asha_id = (select private.my_asha_id()))
$$;

-- The ASHA assigned to the calling mother (so she can see her ASHA's name and photo).
create or replace function private.my_mothers_asha_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.asha_id from public.mothers m where m.user_id = (select auth.uid())
$$;

create or replace function private.is_end_user() returns boolean
language sql stable set search_path = '' as $$
  select current_user in ('authenticated', 'anon')
$$;

revoke all on all functions in schema private from public, anon;
grant execute on function private.my_asha_id(), private.my_mother_id(), private.accessible_mother_ids(),
  private.my_mothers_asha_id(), private.is_end_user(), private.e164(text) to authenticated, service_role;

-- ── New login → profile, role from the allow-list, invited mother linked by phone ──

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p text := private.e164(new.phone);
  asha public.ashas;
begin
  insert into public.profiles (id, phone, role) values (new.id, p, 'mother')
  on conflict (id) do nothing;

  if p is null then
    return new;
  end if;

  update public.ashas set user_id = new.id
  where phone = p and active and user_id is null
  returning * into asha;

  if found then
    update public.profiles set role = 'asha', lang = asha.lang where id = new.id;
  else
    -- An ASHA added her before she had the app (Door A): link that record.
    update public.mothers set user_id = new.id where phone = p and user_id is null;
  end if;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ── Guards: fields the app must not set, even on rows it may otherwise update ──

create or replace function private.guard_profiles() returns trigger
language plpgsql set search_path = '' as $$
begin
  if private.is_end_user()
     and (new.role is distinct from old.role or new.phone is distinct from old.phone or new.id is distinct from old.id) then
    raise exception 'role and phone are assigned by the server' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard before update on public.profiles for each row execute function private.guard_profiles();

create or replace function private.guard_mothers() returns trigger
language plpgsql set search_path = '' as $$
declare
  asha uuid;
begin
  if not private.is_end_user() then
    return new;
  end if;
  asha := private.my_asha_id();

  if tg_op = 'INSERT' then
    -- Self sign-up (Door B): her ASHA, verification and RCH status come later from the server/ASHA.
    if new.asha_id is not null or new.invited_by is not null or new.edd_verified
       or new.status = 'verified' or new.rch_status = 'registered' then
      raise exception 'that field is set by the ASHA or the server' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id or new.user_id is distinct from old.user_id or new.phone is distinct from old.phone
     or new.asha_id is distinct from old.asha_id or new.invited_by is distinct from old.invited_by then
    raise exception 'id, user_id, phone and asha_id are changed by the server only' using errcode = '42501';
  end if;

  if asha is null then
    -- The mother herself: she cannot mark her own data as verified.
    if new.edd_verified is distinct from old.edd_verified
       or (new.status = 'verified' and old.status is distinct from 'verified')
       or (new.rch_status = 'registered' and old.rch_status is distinct from 'registered') then
      raise exception 'only her ASHA can verify this' using errcode = '42501';
    end if;
    -- A new due date from her needs verifying again.
    if new.edd is distinct from old.edd then
      new.edd_verified := false;
    end if;
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.mothers for each row execute function private.guard_mothers();

create or replace function private.guard_checkups() returns trigger
language plpgsql set search_path = '' as $$
declare
  asha uuid;
  prev uuid := case when tg_op = 'UPDATE' then old.verified_by end;
begin
  if not private.is_end_user() or new.verified_by is not distinct from prev then
    return new;
  end if;
  asha := private.my_asha_id();
  if asha is null or new.verified_by is distinct from asha then
    raise exception 'only her ASHA can verify a check-up, as herself' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.checkups for each row execute function private.guard_checkups();

-- Chat: participants may only mark messages read.
create or replace function private.guard_chat_messages() returns trigger
language plpgsql set search_path = '' as $$
declare
  r public.chat_messages;
begin
  if not private.is_end_user() then
    return new;
  end if;
  r := new;
  r.read_at := old.read_at;
  if r is distinct from old then
    raise exception 'only read_at can be changed from the app' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard before update on public.chat_messages for each row execute function private.guard_chat_messages();

-- Alerts: the ASHA may only acknowledge / resolve, as herself.
create or replace function private.guard_alerts() returns trigger
language plpgsql set search_path = '' as $$
declare
  r public.alerts;
begin
  if not private.is_end_user() then
    return new;
  end if;
  r := new;
  r.ack_at := old.ack_at;
  r.ack_by := old.ack_by;
  r.resolved_at := old.resolved_at;
  if r is distinct from old then
    raise exception 'only ack and resolve can be changed from the app' using errcode = '42501';
  end if;
  if new.ack_by is distinct from old.ack_by and new.ack_by is distinct from (select auth.uid()) then
    raise exception 'ack_by must be the caller' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard before update on public.alerts for each row execute function private.guard_alerts();

-- ── Row-level security ────────────────────────────────────────────────────

alter table public.state_numbers      enable row level security;
alter table public.facilities         enable row level security;
alter table public.schemes            enable row level security;
alter table public.week_content       enable row level security;
alter table public.faqs               enable row level security;
alter table public.safety_scripts     enable row level security;
alter table public.profiles           enable row level security;
alter table public.ashas              enable row level security;
alter table public.mothers            enable row level security;
alter table public.emergency_contacts enable row level security;
alter table public.birth_plan         enable row level security;
alter table public.checkups           enable row level security;
alter table public.insurance          enable row level security;
alter table public.mother_schemes     enable row level security;
alter table public.checkins           enable row level security;
alter table public.visits             enable row level security;
alter table public.chat_messages      enable row level security;
alter table public.alerts             enable row level security;
alter table public.sos_events         enable row level security;
alter table public.location_pings     enable row level security;
alter table public.devices            enable row level security;
alter table public.event_log          enable row level security;

-- Nothing is readable without logging in.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

-- Reference and content data: read-only for everyone logged in.
create policy read on public.state_numbers  for select to authenticated using (true);
create policy read on public.facilities     for select to authenticated using (true);
create policy read on public.schemes        for select to authenticated using (true);
create policy read on public.week_content   for select to authenticated using (true);
create policy read on public.faqs           for select to authenticated using (true);
create policy read on public.safety_scripts for select to authenticated using (true);

-- profiles: your own row (inserted by the auth trigger).
create policy own_read   on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy own_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ashas: yourself, or the ASHA assigned to you. Written by the server only.
create policy read on public.ashas for select to authenticated
  using (user_id = (select auth.uid()) or id = (select private.my_mothers_asha_id()));

-- mothers
create policy read on public.mothers for select to authenticated
  using (id in (select private.accessible_mother_ids()));
create policy self_signup on public.mothers for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.my_asha_id()) is null);
create policy edit on public.mothers for update to authenticated
  using (id in (select private.accessible_mother_ids()))
  with check (id in (select private.accessible_mother_ids()));

-- Her own data, edited by her or her ASHA.
create policy read   on public.emergency_contacts for select to authenticated using (mother_id in (select private.accessible_mother_ids()));
create policy add    on public.emergency_contacts for insert to authenticated with check (mother_id in (select private.accessible_mother_ids()));
create policy edit   on public.emergency_contacts for update to authenticated using (mother_id in (select private.accessible_mother_ids())) with check (mother_id in (select private.accessible_mother_ids()));
create policy remove on public.emergency_contacts for delete to authenticated using (mother_id in (select private.accessible_mother_ids()));

create policy read on public.birth_plan for select to authenticated using (mother_id in (select private.accessible_mother_ids()));
create policy add  on public.birth_plan for insert to authenticated with check (mother_id in (select private.accessible_mother_ids()));
create policy edit on public.birth_plan for update to authenticated using (mother_id in (select private.accessible_mother_ids())) with check (mother_id in (select private.accessible_mother_ids()));

create policy read on public.checkups for select to authenticated using (mother_id in (select private.accessible_mother_ids()));
create policy add  on public.checkups for insert to authenticated with check (mother_id in (select private.accessible_mother_ids()));
create policy edit on public.checkups for update to authenticated using (mother_id in (select private.accessible_mother_ids())) with check (mother_id in (select private.accessible_mother_ids()));

create policy read on public.insurance for select to authenticated using (mother_id in (select private.accessible_mother_ids()));
create policy add  on public.insurance for insert to authenticated with check (mother_id in (select private.accessible_mother_ids()));
create policy edit on public.insurance for update to authenticated using (mother_id in (select private.accessible_mother_ids())) with check (mother_id in (select private.accessible_mother_ids()));

create policy read on public.mother_schemes for select to authenticated using (mother_id in (select private.accessible_mother_ids()));
create policy add  on public.mother_schemes for insert to authenticated with check (mother_id in (select private.accessible_mother_ids()));
create policy edit on public.mother_schemes for update to authenticated using (mother_id in (select private.accessible_mother_ids())) with check (mother_id in (select private.accessible_mother_ids()));

create policy read on public.checkins for select to authenticated using (mother_id in (select private.accessible_mother_ids()));
create policy add  on public.checkins for insert to authenticated with check (mother_id = (select private.my_mother_id()));

-- Visits: both see them; only her ASHA logs one, as herself.
create policy read on public.visits for select to authenticated using (mother_id in (select private.accessible_mother_ids()));
create policy add  on public.visits for insert to authenticated
  with check (asha_id = (select private.my_asha_id()) and mother_id in (select private.accessible_mother_ids()));

-- Chat: read by both; written by the API; the app may only set read_at (guard trigger).
create policy read      on public.chat_messages for select to authenticated using (mother_id in (select private.accessible_mother_ids()));
create policy mark_read on public.chat_messages for update to authenticated
  using (mother_id in (select private.accessible_mother_ids())) with check (mother_id in (select private.accessible_mother_ids()));

-- Alerts: read by both; created by the API; acknowledged by her ASHA.
create policy read on public.alerts for select to authenticated using (mother_id in (select private.accessible_mother_ids()));
create policy ack  on public.alerts for update to authenticated
  using (asha_id = (select private.my_asha_id())) with check (asha_id = (select private.my_asha_id()));

-- SOS: read by both (Realtime ticks); created and changed by the API only.
create policy read on public.sos_events for select to authenticated using (mother_id in (select private.accessible_mother_ids()));

-- Location pings: read by both; the mother adds pings to her own open SOS.
create policy read on public.location_pings for select to authenticated
  using (sos_id in (select s.id from public.sos_events s where s.mother_id in (select private.accessible_mother_ids())));
create policy add on public.location_pings for insert to authenticated
  with check (sos_id in (select s.id from public.sos_events s
                         where s.mother_id = (select private.my_mother_id()) and s.status <> 'resolved'));

-- Devices: your own push tokens.
create policy own on public.devices for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Audit log: read by both (ASHA activity timeline); written by the API only.
create policy read on public.event_log for select to authenticated using (mother_id in (select private.accessible_mother_ids()));

-- ── Realtime (postgres_changes respects the policies above) ───────────────
alter publication supabase_realtime add table
  public.mothers, public.checkups, public.mother_schemes, public.birth_plan,
  public.chat_messages, public.alerts, public.sos_events, public.location_pings, public.event_log;
