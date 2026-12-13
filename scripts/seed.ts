/**
 * Demo data: 1 ASHA (Selvi in Bengaluru — Koramangala / HSR Layout) and 8 Bengaluru mothers
 * matching the ASHA dashboard risk states (SOS, high risk, needs visit, due in 30 days, all well).
 * Run: npm run db:seed
 *
 * - Safe to re-run: resets the demo mothers' activity tables (check-ups, plan, alerts, chat, SOS, visits, checkins, log)
 *   so every rehearsal starts cleanly. Rows created manually in the app for other mothers are untouched.
 * - Keeps existing logins: if a demo phone already has an account, it stays linked.
 * - DEMO_MOTHER_PHONE stays on Lakshmi so the mother-side demo continues working.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addDays, eddFromLmp, todayIso, type IsoDate } from '@janani/shared';
import { connect, env, type Sql } from './lib/db';
import { syncVault } from './vault';

const ROOT = join(import.meta.dirname, '..');
const today = todayIso();

// ── fixed ids, so re-running updates instead of duplicating ──
const id = (group: number, n: number) => `00000000-0000-4000-8000-${String(group).padStart(4, '0')}${String(n).padStart(8, '0')}`;
const F = {
  koramangalaPhc: id(1, 10),
  hsrPhc: id(1, 11),
  whitefieldPhc: id(1, 12),
  ecityPhc: id(1, 13),
};
const A = {
  selvi: id(2, 1),
};
const M = {
  selviK: id(3, 1),
  kavitha: id(3, 2),
  meena: id(3, 3),
  priya: id(3, 4),
  lakshmi: id(3, 5),
  anitha: id(3, 6),
  revathi: id(3, 7),
  deepa: id(3, 8),
};
const LEGACY_MOTHER_IDS = [id(3, 9), id(3, 10)];
const SOS_SELVI_ID = id(4, 1);

const fake = (n: number) => `+9100000${String(n).padStart(5, '0')}`;

function e164(name: string, v: string): string {
  if (!/^\+[1-9][0-9]{7,14}$/.test(v)) throw new Error(`${name} must be E.164, like +919876543210`);
  return v;
}

const lmpFor = (weeks: number, days = 0) => addDays(today, -(weeks * 7 + days));
const daysAgoDate = (d: number, hourUtc = 6) => new Date(Date.now() - d * 86_400_000 - (12 - hourUtc) * 3_600_000);

// MoHFW: ANC1 ≤12 wk, ANC2 14–26, ANC3 28–34, ANC4 36+.
const ANC_WEEK = { ANC1: 10, ANC2: 20, ANC3: 30, ANC4: 36 } as const;
type Kind = keyof typeof ANC_WEEK | 'TT' | 'USG' | 'PMSMA';

type MotherSeed = {
  id: string;
  name: string;
  age: number;
  phone: string;
  lang: string;
  village: string;
  weeks: number;
  days?: number;
  eddSource: 'card' | 'lmp_month' | 'months' | 'estimate';
  eddVerified: boolean;
  gravida: number;
  liveChildren: number;
  status: 'invited' | 'active' | 'verified';
  rch: 'none' | 'applied' | 'registered';
  rchNumber: string | null;
  facility: string;
  lat: number;
  lng: number;
  facts: Record<string, unknown>;
  /** per check-up: 'done' | 'done:<daysAgo>' | 'open' | an exact due date (open) | 'overdue:<days>' */
  checkups?: Partial<Record<Kind, string>>;
  contact: { name: string; relation: string; phone: string };
  plan: Partial<Record<'transport' | 'companion' | 'money' | 'hospital' | 'bloodDonor', string>>;
  talkDaysAgo: number;
  notes: { daysAgo: number; text: string }[];
};

async function main() {
  const ashaPhone = e164('DEMO_ASHA_PHONE', env('DEMO_ASHA_PHONE', { required: true }));
  const motherPhone = e164('DEMO_MOTHER_PHONE', env('DEMO_MOTHER_PHONE', { required: true }));
  const contactPhone = env('DEMO_CONTACT_PHONE') ? e164('DEMO_CONTACT_PHONE', env('DEMO_CONTACT_PHONE')) : fake(901);
  if (ashaPhone === motherPhone) throw new Error('DEMO_ASHA_PHONE and DEMO_MOTHER_PHONE must differ');

  const mothers: MotherSeed[] = [
    {
      id: M.selviK,
      name: 'Selvi K.',
      age: 22,
      phone: fake(101),
      lang: 'kn',
      village: 'Koramangala',
      weeks: 30,
      eddSource: 'card',
      eddVerified: true,
      gravida: 1,
      liveChildren: 0,
      status: 'verified',
      rch: 'registered',
      rchNumber: 'KA53-2026-48812',
      facility: F.koramangalaPhc,
      lat: 12.9352,
      lng: 77.6245,
      facts: { rural: false, conditions: [], dangerSigns: ['swelling', 'headache'] },
      checkups: { ANC1: 'done:110', ANC2: 'done:23', ANC3: addDays(today, 5) },
      contact: { name: 'Murugan', relation: 'husband', phone: fake(911) },
      plan: { transport: 'Auto from neighbour', companion: 'Husband', money: 'Saving ₹3,000' },
      talkDaysAgo: 0,
      notes: [
        { daysAgo: 0, text: 'Said her legs are swollen and head hurts since morning' },
        { daysAgo: 3, text: 'Sleeping well, eating iron tablets' },
      ],
    },
    {
      id: M.kavitha,
      name: 'Kavitha',
      age: 26,
      phone: fake(102),
      lang: 'kn',
      village: 'HSR Layout',
      weeks: 35,
      eddSource: 'card',
      eddVerified: true,
      gravida: 2,
      liveChildren: 1,
      status: 'verified',
      rch: 'registered',
      rchNumber: 'KA53-2026-41207',
      facility: F.hsrPhc,
      lat: 12.9121,
      lng: 77.6446,
      facts: { rural: false, conditions: ['Thyroid'], prevDelivery: 'normal', dangerSigns: ['movement'] },
      checkups: { ANC1: 'done:140', ANC2: 'done:60', ANC3: 'done:15', ANC4: addDays(today, 2) },
      contact: { name: 'Saroja', relation: 'mother', phone: fake(912) },
      plan: { transport: '108', companion: 'Mother', money: 'JSY + savings', hospital: 'HSR Layout UPHC' },
      talkDaysAgo: 1,
      notes: [{ daysAgo: 1, text: 'Felt fewer baby kicks since evening' }],
    },
    {
      id: M.meena,
      name: 'Meena',
      age: 31,
      phone: fake(103),
      lang: 'kn',
      village: 'Whitefield',
      weeks: 26,
      eddSource: 'card',
      eddVerified: true,
      gravida: 2,
      liveChildren: 1,
      status: 'verified',
      rch: 'registered',
      rchNumber: 'KA53-2026-52019',
      facility: F.whitefieldPhc,
      lat: 12.9698,
      lng: 77.75,
      facts: { rural: false, conditions: [], prevDelivery: 'cs', dangerSigns: ['fever'] },
      checkups: { ANC1: 'done:100', ANC2: 'done:38', ANC3: addDays(today, 7) },
      contact: { name: 'Rajesh', relation: 'husband', phone: fake(913) },
      plan: { companion: 'Sister' },
      talkDaysAgo: 0,
      notes: [{ daysAgo: 0, text: 'Has fever for two days' }],
    },
    {
      id: M.priya,
      name: 'Priya',
      age: 17,
      phone: fake(104),
      lang: 'kn',
      village: 'Electronic City',
      weeks: 17,
      eddSource: 'months',
      eddVerified: false,
      gravida: 1,
      liveChildren: 0,
      status: 'active',
      rch: 'registered',
      rchNumber: 'KA53-2026-60331',
      facility: F.ecityPhc,
      lat: 12.8456,
      lng: 77.6603,
      facts: { rural: false, conditions: [] },
      checkups: { ANC1: 'done:13', ANC2: addDays(today, 15) },
      contact: { name: 'Valli', relation: 'mother', phone: fake(914) },
      plan: { companion: 'Mother' },
      talkDaysAgo: 2,
      notes: [{ daysAgo: 2, text: 'Asked what food is good for the baby' }],
    },
    {
      // Demo mother (mother app login uses DEMO_MOTHER_PHONE)
      id: M.lakshmi,
      name: 'Lakshmi',
      age: 24,
      phone: motherPhone,
      lang: 'kn',
      village: 'Koramangala',
      weeks: 22,
      eddSource: 'card',
      eddVerified: true,
      gravida: 1,
      liveChildren: 0,
      status: 'active',
      rch: 'none',
      rchNumber: null,
      facility: F.koramangalaPhc,
      lat: 12.9312,
      lng: 77.6215,
      facts: { rural: false, hasBankAccount: true, hasAadhaar: true, bpl: true, welfareCategory: true, govtEmployee: false, delivered: false, conditions: [] },
      checkups: { ANC1: 'done:49', ANC2: addDays(today, 9) },
      contact: { name: 'Karthik', relation: 'husband', phone: contactPhone },
      plan: { companion: 'Husband' },
      talkDaysAgo: 3,
      notes: [{ daysAgo: 3, text: 'Does not have a pregnancy card yet' }],
    },
    {
      id: M.anitha,
      name: 'Anitha',
      age: 28,
      phone: fake(106),
      lang: 'ta',
      village: 'BTM Layout',
      weeks: 37,
      days: 4,
      eddSource: 'card',
      eddVerified: true,
      gravida: 2,
      liveChildren: 1,
      status: 'verified',
      rch: 'registered',
      rchNumber: 'KA53-2026-30118',
      facility: F.hsrPhc,
      lat: 12.9166,
      lng: 77.6101,
      facts: { rural: false, conditions: ['Sugar (diabetes)'], prevDelivery: 'normal' },
      checkups: { ANC1: 'done:160', ANC2: 'done:125', ANC3: 'overdue:12' },
      contact: { name: 'Senthil', relation: 'husband', phone: fake(916) },
      plan: { transport: 'Own bike', companion: 'Husband', money: 'Savings', hospital: 'HSR Layout UPHC' },
      talkDaysAgo: 8,
      notes: [{ daysAgo: 8, text: 'Will go to hospital next week' }],
    },
    {
      id: M.revathi,
      name: 'Revathi',
      age: 25,
      phone: fake(107),
      lang: 'ta',
      village: 'Bellandur',
      weeks: 36,
      eddSource: 'card',
      eddVerified: true,
      gravida: 1,
      liveChildren: 0,
      status: 'verified',
      rch: 'registered',
      rchNumber: 'KA53-2026-44750',
      facility: F.hsrPhc,
      lat: 12.9259,
      lng: 77.6762,
      facts: { rural: false, conditions: [] },
      checkups: { ANC1: 'done:150', ANC2: 'done:70', ANC3: 'done:8', ANC4: addDays(today, 20) },
      contact: { name: 'Bala', relation: 'husband', phone: fake(917) },
      plan: { transport: '108', companion: 'Mother-in-law', money: 'JSY + savings', hospital: 'Koramangala UPHC', bloodDonor: 'Brother (O+)' },
      talkDaysAgo: 1,
      notes: [{ daysAgo: 1, text: 'Birth plan complete, feeling ready' }],
    },
    {
      id: M.deepa,
      name: 'Deepa',
      age: 29,
      phone: fake(108),
      lang: 'en',
      village: 'Indiranagar',
      weeks: 13,
      eddSource: 'card',
      eddVerified: true,
      gravida: 2,
      liveChildren: 1,
      status: 'verified',
      rch: 'registered',
      rchNumber: 'KA53-2026-71002',
      facility: F.koramangalaPhc,
      lat: 12.9784,
      lng: 77.6408,
      facts: { rural: false, conditions: [], prevDelivery: 'normal' },
      checkups: { ANC1: 'done:12', ANC2: addDays(today, 23) },
      contact: { name: 'Vinoth', relation: 'husband', phone: fake(918) },
      plan: { transport: 'Car (brother)', companion: 'Husband', money: 'Savings', hospital: 'Koramangala UPHC', bloodDonor: 'Husband (B+)' },
      talkDaysAgo: 0,
      notes: [{ daysAgo: 0, text: 'Morning sickness is better' }],
    },
  ];

  const sql = connect();
  try {
    await sql.begin(async (tx) => {
      // ── reference data ──
      for (const state of ['KA', 'TN', 'MH', 'GJ', 'UP', 'BR', 'AS']) {
        await tx`insert into public.state_numbers (state) values (${state}) on conflict (state) do nothing`;
      }

      const facilities = [
        { id: F.koramangalaPhc, type: 'PHC', name: 'Koramangala UPHC', state: 'KA', district: 'Bengaluru', village: 'Koramangala', lat: 12.9352, lng: 77.6245, pmsma: true, name_i18n: { en: 'Koramangala UPHC' } },
        { id: F.hsrPhc, type: 'PHC', name: 'HSR Layout UPHC', state: 'KA', district: 'Bengaluru', village: 'HSR Layout', lat: 12.9121, lng: 77.6446, pmsma: true, name_i18n: { en: 'HSR Layout UPHC' } },
        { id: F.whitefieldPhc, type: 'PHC', name: 'Whitefield PHC', state: 'KA', district: 'Bengaluru', village: 'Whitefield', lat: 12.9698, lng: 77.75, pmsma: true, name_i18n: { en: 'Whitefield PHC' } },
        { id: F.ecityPhc, type: 'PHC', name: 'Electronic City PHC', state: 'KA', district: 'Bengaluru', village: 'Electronic City', lat: 12.8456, lng: 77.6603, pmsma: true, name_i18n: { en: 'Electronic City PHC' } },
      ];
      for (const f of facilities) {
        await tx`insert into public.facilities ${tx(f)} on conflict (id) do update set ${tx(f, 'type', 'name', 'name_i18n', 'state', 'district', 'village', 'lat', 'lng', 'pmsma')}`;
      }

      // ── Single ASHA (Selvi, Bengaluru) ──
      const selviRow = {
        id: A.selvi,
        phone: ashaPhone,
        name: 'Selvi',
        lang: 'kn',
        state: 'KA',
        district: 'Bengaluru',
        village_ids: ['Koramangala', 'HSR Layout', 'Whitefield', 'Electronic City', 'BTM Layout', 'Bellandur', 'Indiranagar'],
        phc_id: F.koramangalaPhc,
      };
      await tx`delete from public.ashas where phone = ${selviRow.phone} and id <> ${selviRow.id}`;
      await tx`insert into public.ashas ${tx(selviRow)}
        on conflict (id) do update set ${tx(selviRow, 'phone', 'name', 'lang', 'state', 'district', 'village_ids', 'phc_id')},
          active = true,
          user_id = case when public.ashas.phone = excluded.phone then public.ashas.user_id end`;
      await tx`update public.mothers set asha_id = ${A.selvi} where asha_id is not null and asha_id <> ${A.selvi}`;
      await tx`update public.mothers set invited_by = ${A.selvi} where invited_by is not null and invited_by <> ${A.selvi}`;
      await tx`update public.alerts set asha_id = ${A.selvi} where asha_id is not null and asha_id <> ${A.selvi}`;
      await tx`delete from public.ashas where id <> ${A.selvi}`;

      // ── Reset demo mothers' activity & remove legacy unused seed mothers ──
      const ids = [...Object.values(M), ...LEGACY_MOTHER_IDS];
      for (const t of ['event_log', 'sos_events', 'alerts', 'chat_messages', 'visits', 'checkins', 'mother_schemes', 'insurance',
        'checkups', 'birth_plan', 'emergency_contacts'] as const) {
        await tx`delete from ${tx('public.' + t)} where mother_id in ${tx(ids)}`;
      }
      await tx`delete from public.mothers where id in ${tx(LEGACY_MOTHER_IDS)}`;

      // ── Seed 8 Bengaluru mothers under Selvi ──
      for (const m of mothers) {
        const lmp = lmpFor(m.weeks, m.days ?? 0);
        const row = {
          id: m.id,
          phone: m.phone,
          name: m.name,
          age: m.age,
          lang: m.lang,
          state: 'KA',
          district: 'Bengaluru',
          village: m.village,
          lat: m.lat,
          lng: m.lng,
          lmp,
          edd: eddFromLmp(lmp),
          edd_source: m.eddSource,
          edd_verified: m.eddVerified,
          gravida: m.gravida,
          live_children: m.liveChildren,
          asha_id: A.selvi,
          invited_by: A.selvi,
          rch_number: m.rchNumber,
          rch_status: m.rch,
          status: m.status,
          facts: { state: 'KA', age: m.age, gravida: m.gravida, liveChildren: m.liveChildren, ...m.facts },
          consent_version: 'v1',
          consent_at: daysAgoDate(30),
          shared_phone: false,
          delivered_at: null,
          onboarding: {},
          onboarded_at: daysAgoDate(30),
          landmark_audio_url: null,
          mcp_photo_url: null,
          guardian_relation: null,
          guardian_consent_at: null,
        };
        await tx`delete from public.mothers where phone = ${m.phone} and id <> ${m.id}`;
        await tx`insert into public.mothers ${tx(row)}
          on conflict (id) do update set ${tx(row, ...(Object.keys(row).filter((k) => k !== 'id') as (keyof typeof row)[]))},
            user_id = case when public.mothers.phone = excluded.phone then public.mothers.user_id end`;

        // Check-ups
        for (const [kind, planSpec] of Object.entries(m.checkups ?? {}) as [Kind, string][]) {
          let due: IsoDate;
          let done: Date | null = null;
          if (/^\d{4}-\d{2}-\d{2}$/.test(planSpec)) {
            due = planSpec;
          } else if (planSpec.startsWith('overdue:')) {
            due = addDays(today, -Number(planSpec.split(':')[1]));
          } else if (planSpec.startsWith('done:')) {
            const agoDays = Number(planSpec.split(':')[1]);
            due = addDays(today, -agoDays);
            done = new Date(`${due}T05:30:00Z`);
          } else {
            const week = kind in ANC_WEEK ? ANC_WEEK[kind as keyof typeof ANC_WEEK] : kind === 'TT' ? 16 : 20;
            due = addDays(lmp, week * 7);
            if (planSpec === 'done') done = new Date(`${due}T05:30:00Z`);
          }
          const values = done && kind.startsWith('ANC') ? { hb: 10.8, bp: '118/76', weightKg: 54 } : {};
          await tx`insert into public.checkups ${tx({
            mother_id: m.id,
            kind,
            due_date: due,
            done_at: done,
            facility_id: m.facility,
            values,
            verified_by: done ? A.selvi : null,
          })}`;
        }

        // Emergency contact
        await tx`insert into public.emergency_contacts ${tx({
          mother_id: m.id,
          name: m.contact.name,
          relation: m.contact.relation,
          phone: m.contact.phone,
          priority: 1,
        })}`;

        // 5-item birth plan
        const planItems = (['transport', 'companion', 'money', 'hospital', 'bloodDonor'] as const).map((item) => ({
          mother_id: m.id,
          item,
          status: m.plan[item] ? 'confirmed' : 'missing',
          value: m.plan[item] ?? null,
        }));
        await tx`insert into public.birth_plan ${tx(planItems)}`;

        // Weekly check-in (tracks "Talked to Janani" & voice note summary)
        await tx`insert into public.checkins ${tx({
          mother_id: m.id,
          week: m.weeks,
          mood: (m.facts.dangerSigns as string[] | undefined)?.length ? 'low' : 'good',
          answers: { summary: m.notes[0]?.text ?? 'Checked in with Janani' },
          created_at: daysAgoDate(m.talkDaysAgo),
        })}`;

        // Voice notes / visit summaries
        for (const note of m.notes) {
          await tx`insert into public.visits ${tx({
            mother_id: m.id,
            asha_id: A.selvi,
            visited_at: daysAgoDate(note.daysAgo),
            note_text: note.text,
            summary: { text: note.text },
          })}`;
        }
      }

      // Insurance for Lakshmi
      await tx`insert into public.insurance ${tx({ mother_id: M.lakshmi, scheme: 'PMJAY', number: 'DEMO-PMJAY-0001' })}`;

      // Active SOS event for Selvi K.
      const sosAt = new Date(Date.now() - 10 * 60_000);
      await tx`insert into public.sos_events ${tx({
        id: SOS_SELVI_ID,
        mother_id: M.selviK,
        category: 'pre_eclampsia',
        status: 'active',
        lat: 12.9352,
        lng: 77.6245,
        accuracy_m: 18,
        channels: { asha: { status: 'sent', at: sosAt.toISOString() }, contact: { status: 'sent', name: 'Murugan', at: sosAt.toISOString() } },
        created_at: sosAt,
      })}`;

      // Open alerts matching the HTML dashboard's Alerts tab
      await tx`insert into public.alerts ${tx([
        { mother_id: M.selviK, asha_id: A.selvi, type: 'sos', severity: 'urgent', payload: { sosId: SOS_SELVI_ID, category: 'pre_eclampsia', signs: ['swelling', 'headache'] }, created_at: sosAt },
        { mother_id: M.meena, asha_id: A.selvi, type: 'danger_sign', severity: 'urgent', payload: { category: 'fever', sign: 'fever' }, created_at: new Date(Date.now() - 60 * 60_000) },
        { mother_id: M.kavitha, asha_id: A.selvi, type: 'danger_sign', severity: 'urgent', payload: { category: 'reduced_movement', sign: 'movement' }, created_at: daysAgoDate(1) },
        { mother_id: M.anitha, asha_id: A.selvi, type: 'missed_checkup', severity: 'warn', payload: { kind: 'ANC3', reason: 'missedCheckin' }, created_at: daysAgoDate(0, 8) },
        { mother_id: M.lakshmi, asha_id: A.selvi, type: 'rch_missing', severity: 'info', payload: { reason: 'newMother' }, created_at: daysAgoDate(3) },
        { mother_id: M.revathi, asha_id: A.selvi, type: 'unverified', severity: 'info', payload: { reason: 'planDone' }, created_at: daysAgoDate(1) },
      ])}`;

      // Link existing logins
      await tx`update public.ashas a set user_id = p.id from public.profiles p
               where p.phone = a.phone and a.user_id is null and a.id = ${A.selvi}`;
      await tx`update public.profiles p set role = 'asha' from public.ashas a where a.user_id = p.id and p.role <> 'asha'`;
      await tx`update public.mothers m set user_id = p.id from public.profiles p
               where p.phone = m.phone and m.user_id is null and p.role = 'mother' and m.id in ${tx(Object.values(M))}`;

      await loadSchemes(tx as unknown as Sql);
    });

    console.log(`Seeded for ${today} (IST):`);
    console.log('  4 Bengaluru facilities (Koramangala, HSR Layout, Whitefield, Electronic City)');
    console.log('  1 ASHA: Selvi (Bengaluru, DEMO_ASHA_PHONE)');
    console.log('  8 mothers assigned to Selvi: Selvi K. (SOS), Kavitha, Meena, Priya, Lakshmi (DEMO_MOTHER_PHONE), Anitha, Revathi, Deepa');
    console.log('  1 active SOS + 6 open alerts + birth plans + check-ups + visits seeded');
    await syncVault(sql);
  } finally {
    await sql.end();
  }
}

async function loadSchemes(sql: Sql) {
  const dir = join(ROOT, 'content/schemes');
  if (!existsSync(dir)) {
    console.log('  schemes: content/schemes/ not written yet (M4), skipped');
    return;
  }
  let n = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const list = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Array<Record<string, any>>;
    for (const s of list) {
      const row = {
        id: s.id, level: s.level, state: s.state ?? null, kind: s.kind, name: s.name, amount: s.amount ?? null, benefit: s.benefit,
        rules: s.rules, documents: s.documents ?? [], office: s.office, steps: s.steps ?? [], priority: s.priority ?? 100,
        source_url: s.source.url, checked_on: s.source.checked,
      };
      await sql`insert into public.schemes ${sql(row)} on conflict (id) do update set ${sql(row, ...(Object.keys(row).filter((k) => k !== 'id') as (keyof typeof row)[]))}`;
      n++;
    }
  }
  console.log(`  schemes: ${n} loaded from content/schemes/`);
}

await main();
