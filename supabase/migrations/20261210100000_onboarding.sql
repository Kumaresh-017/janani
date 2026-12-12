-- M5 onboarding: her raw Day-1 answers (what the columns cannot hold, e.g. "don't know"
-- on months, the last-period month, "no" to the card) and when she finished.
alter table public.mothers
  add column onboarding   jsonb not null default '{}',
  add column onboarded_at timestamptz;

comment on column public.mothers.onboarding is
  'Day-1 answers as given: door, confirmed, months, lmp, moving, belly, firstBaby, landmark, asha, contact, card, shared, under18';
