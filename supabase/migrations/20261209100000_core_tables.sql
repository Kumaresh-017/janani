-- Janani core schema (architecture.md §7).
--
-- Naming notes:
--   * `profiles` is the doc's `users` table (auth.users already exists).
--   * `ashas` doubles as the ASHA allow-list: a row is seeded with a phone number,
--     and the auth trigger links it to the auth user who logs in with that phone.
--   * `mothers` can exist before she has an account (an ASHA added her). Her account
--     is linked by phone on first login. So mothers.id, not user_id, is the key every
--     other table uses.
--   * Enum-like columns use CHECK constraints (easy to extend in a later migration).
--     Values match packages/shared (CheckupKind, PlanItem, DANGER_CATEGORIES, EddSource).

create extension if not exists pgcrypto with schema extensions;

-- Helper functions live here: not exposed through the Data API.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- E.164: auth.users stores phones without the '+'.
create or replace function private.e164(p text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p is null or btrim(p) = '' then null
    when btrim(p) like '+%' then regexp_replace(btrim(p), '[^0-9+]', '', 'g')
    else '+' || regexp_replace(p, '[^0-9]', '', 'g')
  end
$$;

-- ── Reference data ─────────────────────────────────────────────────────────

create table public.state_numbers (
  state              text primary key,
  ambulance          text not null default '108',
  emergency          text not null default '112',
  maternal_transport text not null default '102',
  health_helpline    text not null default '104',
  women_helpline     text not null default '181',
  updated_at         timestamptz not null default now()
);

create table public.facilities (
  id         uuid primary key default gen_random_uuid(),
  type       text not null check (type in ('SC', 'PHC', 'CHC', 'DH')),
  name       text not null,
  name_i18n  jsonb not null default '{}',
  address    text,
  phone      text,
  lat        double precision,
  lng        double precision,
  state      text not null,
  district   text,
  village    text,
  -- runs PMSMA free check-ups (9th of every month)
  pmsma      boolean not null default false,
  created_at timestamptz not null default now()
);
create index facilities_state_district on public.facilities (state, district);

-- Mirrors packages/shared Scheme; content/schemes/*.json is the source of truth.
create table public.schemes (
  id          text primary key,
  level       text not null check (level in ('central', 'state')),
  state       text,
  kind        text not null check (kind in ('cash', 'service', 'insurance', 'kit')),
  name        jsonb not null,
  amount      integer,
  benefit     text not null,
  rules       jsonb not null,
  documents   text[] not null default '{}',
  office      text not null,
  steps       jsonb not null default '[]',
  priority    integer not null default 100,
  source_url  text not null,
  checked_on  date not null,
  updated_at  timestamptz not null default now(),
  check (level = 'central' or state is not null)
);

-- Static content, bundled in the app and mirrored here (filled in M4).
create table public.week_content (
  week      smallint not null check (week between 1 and 42),
  lang      text not null,
  title     text not null,
  body      text not null,
  baby_size text,
  tips      jsonb not null default '[]',
  audio_key text,
  primary key (week, lang)
);

create table public.faqs (
  id        text not null,
  lang      text not null,
  category  text not null,
  question  text not null,
  answer    text not null,
  audio_key text,
  primary key (id, lang)
);

create table public.safety_scripts (
  category   text not null,
  lang       text not null,
  steps      jsonb not null default '[]',
  audio_keys jsonb not null default '[]',
  primary key (category, lang)
);

-- ── People ────────────────────────────────────────────────────────────────

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  phone      text unique,
  role       text not null default 'mother' check (role in ('mother', 'asha')),
  lang       text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The ASHA allow-list. Only the server (service role / seed) writes here.
create table public.ashas (
  id          uuid primary key default gen_random_uuid(),
  phone       text not null unique check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  user_id     uuid unique references public.profiles (id) on delete set null,
  name        text not null,
  photo_url   text,
  lang        text not null default 'hi',
  state       text not null,
  district    text,
  village_ids text[] not null default '{}',
  phc_id      uuid references public.facilities (id) on delete set null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.mothers (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid unique references public.profiles (id) on delete set null,
  phone               text unique check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  name                text,
  age                 smallint check (age between 10 and 60),
  is_minor            boolean generated always as (age < 18) stored,
  guardian_name       text,
  guardian_relation   text,
  guardian_consent_at timestamptz,
  lang                text not null default 'en',
  state               text,
  district            text,
  village             text,
  landmark_audio_url  text,
  lat                 double precision,
  lng                 double precision,
  lmp                 date,
  edd                 date,
  edd_source          text check (edd_source in ('card', 'lmp_month', 'months', 'estimate')),
  edd_verified        boolean not null default false,
  gravida             smallint check (gravida between 1 and 15),
  live_children       smallint check (live_children between 0 and 15),
  asha_id             uuid references public.ashas (id) on delete set null,
  invited_by          uuid references public.ashas (id) on delete set null,
  rch_number          text,
  rch_status          text not null default 'none' check (rch_status in ('none', 'applied', 'registered')),
  mcp_photo_url       text,
  shared_phone        boolean not null default false,
  phone_time_pref     text,
  -- scheme facts the rules engine needs (bpl, hasBankAccount, ...): packages/shared Facts
  facts               jsonb not null default '{}',
  consent_version     text,
  consent_at          timestamptz,
  status              text not null default 'invited' check (status in ('invited', 'active', 'verified')),
  delivered_at        date,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index mothers_asha on public.mothers (asha_id);

create table public.emergency_contacts (
  id          uuid primary key default gen_random_uuid(),
  mother_id   uuid not null references public.mothers (id) on delete cascade,
  name        text not null,
  relation    text,
  phone       text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  priority    smallint not null default 1,
  notified_at timestamptz,
  created_at  timestamptz not null default now()
);
create index emergency_contacts_mother on public.emergency_contacts (mother_id, priority);

create table public.birth_plan (
  mother_id  uuid not null references public.mothers (id) on delete cascade,
  item       text not null check (item in ('transport', 'companion', 'money', 'hospital', 'bloodDonor')),
  value      text,
  status     text not null default 'missing' check (status in ('missing', 'pending', 'confirmed')),
  asked_at   timestamptz,
  updated_at timestamptz not null default now(),
  primary key (mother_id, item)
);

create table public.checkups (
  id               uuid primary key default gen_random_uuid(),
  mother_id        uuid not null references public.mothers (id) on delete cascade,
  kind             text not null check (kind in ('ANC1', 'ANC2', 'ANC3', 'ANC4', 'PMSMA', 'USG', 'TT', 'LAB')),
  due_date         date not null,
  done_at          timestamptz,
  facility_id      uuid references public.facilities (id) on delete set null,
  -- Hb, BP, weight, ...
  values           jsonb not null default '{}',
  photo_urls       text[] not null default '{}',
  verified_by      uuid references public.ashas (id) on delete set null,
  notes            text,
  reminder_push_at timestamptz,
  reminder_call_at timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index checkups_mother_due on public.checkups (mother_id, due_date);
create index checkups_open_due on public.checkups (due_date) where done_at is null;

create table public.insurance (
  id          uuid primary key default gen_random_uuid(),
  mother_id   uuid not null references public.mothers (id) on delete cascade,
  scheme      text not null,
  number      text,
  photo_url   text,
  verified_by uuid references public.ashas (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index insurance_mother on public.insurance (mother_id);

create table public.mother_schemes (
  mother_id  uuid not null references public.mothers (id) on delete cascade,
  scheme_id  text not null references public.schemes (id) on delete cascade,
  status     text not null check (status in ('eligible', 'maybe', 'applied', 'received', 'not_eligible')),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (mother_id, scheme_id)
);

-- Weekly check-in answers (mood + 1–2 questions).
create table public.checkins (
  id         uuid primary key default gen_random_uuid(),
  mother_id  uuid not null references public.mothers (id) on delete cascade,
  week       smallint,
  mood       text check (mood in ('good', 'okay', 'low')),
  answers    jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index checkins_mother on public.checkins (mother_id, created_at desc);

-- ASHA home visits; summary comes from Claude via /visits/summary.
create table public.visits (
  id             uuid primary key default gen_random_uuid(),
  mother_id      uuid not null references public.mothers (id) on delete cascade,
  asha_id        uuid references public.ashas (id) on delete set null,
  visited_at     timestamptz not null default now(),
  note_audio_url text,
  note_text      text,
  summary        jsonb,
  created_at     timestamptz not null default now()
);
create index visits_mother on public.visits (mother_id, visited_at desc);

-- ── Messages, alerts, SOS ─────────────────────────────────────────────────

-- One thread per mother (her and her ASHA). Written by the API (/chat/send).
create table public.chat_messages (
  id             uuid primary key default gen_random_uuid(),
  mother_id      uuid not null references public.mothers (id) on delete cascade,
  sender_id      uuid references public.profiles (id) on delete set null,
  sender_role    text not null check (sender_role in ('mother', 'asha', 'system')),
  orig_lang      text not null,
  orig_text      text,
  audio_url      text,
  translations   jsonb not null default '{}',
  urgent         boolean not null default false,
  read_at        timestamptz,
  sms_fallback_at timestamptz,
  created_at     timestamptz not null default now()
);
create index chat_messages_thread on public.chat_messages (mother_id, created_at);

create table public.alerts (
  id          uuid primary key default gen_random_uuid(),
  mother_id   uuid not null references public.mothers (id) on delete cascade,
  asha_id     uuid references public.ashas (id) on delete set null,
  type        text not null check (type in ('sos', 'danger_sign', 'missed_checkup', 'rch_missing', 'scheme_pending',
                                            'low_mood', 'self_harm', 'unverified', 'question')),
  severity    text not null default 'info' check (severity in ('info', 'warn', 'urgent')),
  payload     jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  ack_at      timestamptz,
  ack_by      uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz
);
create index alerts_asha_open on public.alerts (asha_id, created_at desc) where resolved_at is null;
create index alerts_mother on public.alerts (mother_id, created_at desc);

-- id is generated by the phone, so a replayed outbox entry is idempotent.
create table public.sos_events (
  id                 uuid primary key,
  mother_id          uuid not null references public.mothers (id) on delete cascade,
  category           text not null check (category in ('bleeding', 'labour', 'fits', 'reduced_movement', 'pre_eclampsia', 'other')),
  status             text not null default 'active' check (status in ('active', 'acked', 'resolved')),
  lat                double precision,
  lng                double precision,
  accuracy_m         real,
  -- live-location link is an HMAC token (LOC_TOKEN_SECRET); only its expiry is stored
  token_expires_at   timestamptz,
  -- per channel: push / sms / call / sim_sms → status, ids, times
  channels           jsonb not null default '{}',
  escalation_step    smallint not null default 0,
  next_escalation_at timestamptz,
  acked_at           timestamptz,
  acked_by           uuid references public.profiles (id) on delete set null,
  outcome            text check (outcome in ('reached_facility', 'resolved_at_home', 'referred', 'false_alarm', 'other')),
  resolved_at        timestamptz,
  -- started on the SIM while offline, synced later
  started_offline    boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index sos_events_mother on public.sos_events (mother_id, created_at desc);
create index sos_events_open on public.sos_events (next_escalation_at) where status <> 'resolved';

create table public.location_pings (
  id         bigint generated always as identity primary key,
  sos_id     uuid not null references public.sos_events (id) on delete cascade,
  lat        double precision not null,
  lng        double precision not null,
  accuracy_m real,
  at         timestamptz not null default now()
);
create index location_pings_sos on public.location_pings (sos_id, at desc);

-- Expo push tokens, one row per installed app.
create table public.devices (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  expo_push_token text not null unique,
  platform        text not null check (platform in ('android', 'ios')),
  app_version     text,
  last_seen_at    timestamptz not null default now(),
  created_at      timestamptz not null default now()
);
create index devices_user on public.devices (user_id);

-- Audit trail of everything that happened (SOS steps, SMS, calls, pushes, closers).
-- Written by the API only; shown on the ASHA's activity timeline.
create table public.event_log (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  actor_id  uuid references public.profiles (id) on delete set null,
  mother_id uuid references public.mothers (id) on delete cascade,
  sos_id    uuid references public.sos_events (id) on delete cascade,
  -- e.g. sos.started, sms.sent, call.completed, push.sent, twilio.skipped_unverified
  kind      text not null,
  channel   text check (channel in ('push', 'sms', 'sim_sms', 'call', 'app', 'realtime', 'cron', 'system')),
  status    text,
  detail    jsonb not null default '{}'
);
create index event_log_mother on public.event_log (mother_id, at desc);
create index event_log_sos on public.event_log (sos_id, at);

-- ── updated_at ────────────────────────────────────────────────────────────

create trigger touch before update on public.profiles       for each row execute function private.touch_updated_at();
create trigger touch before update on public.mothers        for each row execute function private.touch_updated_at();
create trigger touch before update on public.birth_plan     for each row execute function private.touch_updated_at();
create trigger touch before update on public.checkups       for each row execute function private.touch_updated_at();
create trigger touch before update on public.mother_schemes for each row execute function private.touch_updated_at();
create trigger touch before update on public.sos_events     for each row execute function private.touch_updated_at();
create trigger touch before update on public.schemes        for each row execute function private.touch_updated_at();
create trigger touch before update on public.state_numbers  for each row execute function private.touch_updated_at();
