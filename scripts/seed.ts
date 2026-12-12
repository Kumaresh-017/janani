/**
 * Demo data: 2 ASHAs (Selvi in Tamil Nadu, Sunita in Uttar Pradesh) and 10 mothers across the
 * 6 demo states (demo-scope.md). Run:  npm run db:seed
 *
 * - Safe to re-run: it RESETS the demo mothers' data (check-ups, plan, alerts, chat, SOS, log)
 *   so every rehearsal starts the same. Rows created in the app for other people are untouched.
 * - Dates are relative to today (IST), so "ANC-3 on the 12th" and "37 weeks" stay true.
 * - Keeps existing logins: if a demo phone already has an account, it stays linked.
 * - Facility names are real places, used for the demo only: types, addresses and coordinates are
 *   approximate and no real facility phone numbers are stored.
 * - Non-demo people get +9100000… numbers, which are not valid Indian mobiles and cannot be dialled.
 * - Also loads content/schemes/*.json when present, and writes the pg_cron settings to Vault.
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
const F = { melurPhc: id(1, 1), melurGh: id(1, 2), maduraiDh: id(1, 3), dewaChc: id(1, 4), barabankiDh: id(1, 5),
  khedPhc: id(1, 6), borsadChc: id(1, 7), bodhgayaPhc: id(1, 8), rangiaChc: id(1, 9),
  koramangalaPhc: id(1, 10), hsrPhc: id(1, 11), whitefieldPhc: id(1, 12), ecityPhc: id(1, 13), chennaiPhc: id(1, 14) };
const A = {
  selvi: id(2, 1), sunita: id(2, 2),
  latha: id(2, 3), deepa: id(2, 4), kavya: id(2, 5), roopa: id(2, 6),
  anitha: id(2, 7), revathi: id(2, 8), pooja: id(2, 9), savita: id(2, 10), meera: id(2, 11),
};
const M = { lakshmi: id(3, 1), kavitha: id(3, 2), meena: id(3, 3), priya: id(3, 4), rekha: id(3, 5), geeta: id(3, 6),
  anjali: id(3, 7), hetal: id(3, 8), rubi: id(3, 9), jonali: id(3, 10) };
const fake = (n: number) => `+9100000${String(n).padStart(5, '0')}`;

function e164(name: string, v: string): string {
  if (!/^\+[1-9][0-9]{7,14}$/.test(v)) throw new Error(`${name} must be E.164, like +919876543210`);
  return v;
}

/** Next date with day-of-month `day`, at least `minAhead` days from today. */
function nextDayOfMonth(day: number, minAhead: number): IsoDate {
  for (let i = minAhead; i < minAhead + 62; i++) {
    const d = addDays(today, i);
    if (Number(d.slice(8, 10)) === day) return d;
  }
  throw new Error('unreachable');
}

const lmpFor = (weeks: number, days = 0) => addDays(today, -(weeks * 7 + days));

// MoHFW: ANC1 ≤12 wk, ANC2 14–26, ANC3 28–34, ANC4 36+.
const ANC_WEEK = { ANC1: 10, ANC2: 20, ANC3: 30, ANC4: 36 } as const;
type Kind = keyof typeof ANC_WEEK | 'TT' | 'USG' | 'PMSMA';

type MotherSeed = {
  id: string; name: string; age: number; phone: string; lang: string; state: string; district: string; village: string;
  weeks: number; days?: number; eddSource: 'card' | 'lmp_month' | 'months' | 'estimate'; eddVerified: boolean;
  gravida: number; liveChildren: number; asha: string | null; status: 'invited' | 'active' | 'verified';
  rch: 'none' | 'applied' | 'registered'; facility: string; lat: number; lng: number;
  facts: Record<string, unknown>;
  /** per check-up: 'done' | 'open' | an exact due date (open) | 'overdue:<days>' */
  checkups?: Partial<Record<Kind, string>>;
};

async function main() {
  const ashaTn = e164('DEMO_ASHA_PHONE_TN', env('DEMO_ASHA_PHONE_TN', { required: true }));
  const ashaUp = env('DEMO_ASHA_PHONE_UP') ? e164('DEMO_ASHA_PHONE_UP', env('DEMO_ASHA_PHONE_UP')) : fake(2);
  const motherPhone = e164('DEMO_MOTHER_PHONE', env('DEMO_MOTHER_PHONE', { required: true }));
  const contactPhone = env('DEMO_CONTACT_PHONE') ? e164('DEMO_CONTACT_PHONE', env('DEMO_CONTACT_PHONE')) : fake(901);
  const phones = [ashaTn, ashaUp, motherPhone];
  if (new Set(phones).size !== phones.length) throw new Error('DEMO_ASHA_PHONE_TN, DEMO_ASHA_PHONE_UP and DEMO_MOTHER_PHONE must all differ');

  const lakshmiAnc3 = nextDayOfMonth(12, 2);

  const mothers: MotherSeed[] = [
    // The demo mother (Door A: Selvi added her; she logs in with DEMO_MOTHER_PHONE).
    { id: M.lakshmi, name: 'Lakshmi', age: 24, phone: motherPhone, lang: 'ta', state: 'TN', district: 'Madurai', village: 'Melur',
      weeks: 27, days: 3, eddSource: 'card', eddVerified: true, gravida: 2, liveChildren: 1, asha: A.selvi, status: 'invited',
      rch: 'registered', facility: F.melurPhc, lat: 10.0313, lng: 78.3381,
      facts: { rural: true, hasBankAccount: true, hasAadhaar: true, bpl: true, welfareCategory: true, govtEmployee: false, delivered: false },
      checkups: { ANC1: 'done', ANC2: 'done', TT: 'done', ANC3: lakshmiAnc3 } },
    { id: M.kavitha, name: 'Kavitha', age: 27, phone: fake(101), lang: 'ta', state: 'TN', district: 'Madurai', village: 'Melur',
      weeks: 37, eddSource: 'card', eddVerified: true, gravida: 1, liveChildren: 0, asha: A.selvi, status: 'verified',
      rch: 'registered', facility: F.melurPhc, lat: 10.035, lng: 78.341,
      facts: { rural: true, hasBankAccount: true, hasAadhaar: true },
      checkups: { ANC1: 'done', ANC2: 'done', ANC3: 'done', TT: 'done', ANC4: addDays(today, 2) } },
    { id: M.meena, name: 'Meena', age: 19, phone: fake(102), lang: 'ta', state: 'TN', district: 'Madurai', village: 'Thiruvadavur',
      weeks: 22, eddSource: 'estimate', eddVerified: false, gravida: 1, liveChildren: 0, asha: A.selvi, status: 'active',
      rch: 'applied', facility: F.melurPhc, lat: 10.0105, lng: 78.296,
      facts: { rural: true }, checkups: { ANC1: 'done', ANC2: 'overdue:8' } },
    { id: M.priya, name: 'Priya', age: 22, phone: fake(103), lang: 'ta', state: 'TN', district: 'Madurai', village: 'Melur',
      weeks: 10, eddSource: 'months', eddVerified: false, gravida: 1, liveChildren: 0, asha: A.selvi, status: 'active',
      rch: 'none', facility: F.melurPhc, lat: 10.029, lng: 78.336,
      facts: { rural: true, hasBankAccount: false }, checkups: { ANC1: addDays(today, 6) } },
    { id: M.rekha, name: 'Rekha', age: 25, phone: fake(104), lang: 'hi', state: 'UP', district: 'Barabanki', village: 'Dewa',
      weeks: 32, eddSource: 'card', eddVerified: true, gravida: 2, liveChildren: 1, asha: A.selvi, status: 'verified',
      rch: 'registered', facility: F.dewaChc, lat: 26.979, lng: 81.163,
      facts: { rural: true, hasBankAccount: true, bpl: true }, checkups: { ANC1: 'done', ANC2: 'done', TT: 'done', ANC3: addDays(today, 5) } },
    { id: M.geeta, name: 'Geeta', age: 21, phone: fake(105), lang: 'hi', state: 'UP', district: 'Barabanki', village: 'Dewa',
      weeks: 14, eddSource: 'lmp_month', eddVerified: false, gravida: 1, liveChildren: 0, asha: A.selvi, status: 'active',
      rch: 'none', facility: F.dewaChc, lat: 26.981, lng: 81.17, facts: { rural: true }, checkups: { ANC1: 'done' } },
    // Self sign-up (Door B), no ASHA assigned yet.
    { id: M.anjali, name: 'Anjali', age: 26, phone: fake(106), lang: 'mr', state: 'MH', district: 'Pune', village: 'Khed',
      weeks: 24, eddSource: 'lmp_month', eddVerified: false, gravida: 1, liveChildren: 0, asha: null, status: 'active',
      rch: 'none', facility: F.khedPhc, lat: 18.845, lng: 73.885, facts: { rural: true }, checkups: { ANC1: 'done', ANC2: 'open' } },
    { id: M.hetal, name: 'Hetal', age: 28, phone: fake(107), lang: 'gu', state: 'GJ', district: 'Anand', village: 'Borsad',
      weeks: 30, eddSource: 'card', eddVerified: false, gravida: 2, liveChildren: 1, asha: null, status: 'active',
      rch: 'registered', facility: F.borsadChc, lat: 22.408, lng: 72.899, facts: { rural: true }, checkups: { ANC1: 'done', ANC2: 'done', ANC3: 'open' } },
    { id: M.rubi, name: 'Rubi', age: 20, phone: fake(108), lang: 'hi', state: 'BR', district: 'Gaya', village: 'Bodh Gaya',
      weeks: 18, eddSource: 'months', eddVerified: false, gravida: 1, liveChildren: 0, asha: null, status: 'active',
      rch: 'none', facility: F.bodhgayaPhc, lat: 24.695, lng: 84.991, facts: { rural: true }, checkups: { ANC1: 'done' } },
    { id: M.jonali, name: 'Jonali', age: 23, phone: fake(109), lang: 'as', state: 'AS', district: 'Kamrup', village: 'Rangia',
      weeks: 26, eddSource: 'lmp_month', eddVerified: false, gravida: 1, liveChildren: 0, asha: null, status: 'active',
      rch: 'applied', facility: F.rangiaChc, lat: 26.449, lng: 91.611, facts: { rural: true }, checkups: { ANC1: 'done', ANC2: 'done' } },
  ];

  const sql = connect();
  try {
    await sql.begin(async (tx) => {
      // ── reference data ──
      for (const state of ['TN', 'MH', 'GJ', 'UP', 'BR', 'AS', 'KA']) {
        await tx`insert into public.state_numbers (state) values (${state}) on conflict (state) do nothing`;
      }

      const facilities = [
        { id: F.melurPhc, type: 'PHC', name: 'Melur PHC', state: 'TN', district: 'Madurai', village: 'Melur', lat: 10.0326, lng: 78.3392, pmsma: true, name_i18n: { ta: 'மேலூர் ஆரம்ப சுகாதார நிலையம்' } },
        { id: F.melurGh, type: 'CHC', name: 'Government Hospital, Melur', state: 'TN', district: 'Madurai', village: 'Melur', lat: 10.0339, lng: 78.3367, pmsma: true, name_i18n: { ta: 'அரசு மருத்துவமனை, மேலூர்' } },
        { id: F.maduraiDh, type: 'DH', name: 'Government Rajaji Hospital, Madurai', state: 'TN', district: 'Madurai', village: 'Madurai', lat: 9.9286, lng: 78.1347, pmsma: true, name_i18n: { ta: 'அரசு இராஜாஜி மருத்துவமனை, மதுரை' } },
        { id: F.chennaiPhc, type: 'PHC', name: 'Adyar UPHC, Chennai', state: 'TN', district: 'Chennai', village: 'Adyar', lat: 13.0012, lng: 80.2565, pmsma: true, name_i18n: { ta: 'அடையாறு ஆரம்ப சுகாதார நிலையம்' } },
        { id: F.dewaChc, type: 'CHC', name: 'CHC Dewa', state: 'UP', district: 'Barabanki', village: 'Dewa', lat: 26.9806, lng: 81.1669, pmsma: true, name_i18n: { hi: 'सीएचसी देवा' } },
        { id: F.barabankiDh, type: 'DH', name: 'District Hospital, Barabanki', state: 'UP', district: 'Barabanki', village: 'Barabanki', lat: 26.9268, lng: 81.1834, pmsma: true, name_i18n: { hi: 'जिला अस्पताल, बाराबंकी' } },
        { id: F.khedPhc, type: 'PHC', name: 'PHC Khed', state: 'MH', district: 'Pune', village: 'Khed', lat: 18.8436, lng: 73.8846, pmsma: true, name_i18n: { mr: 'प्राथमिक आरोग्य केंद्र, खेड' } },
        { id: F.borsadChc, type: 'CHC', name: 'CHC Borsad', state: 'GJ', district: 'Anand', village: 'Borsad', lat: 22.4074, lng: 72.8987, pmsma: true, name_i18n: { gu: 'સામુહિક આરોગ્ય કેન્દ્ર, બોરસદ' } },
        { id: F.bodhgayaPhc, type: 'PHC', name: 'PHC Bodh Gaya', state: 'BR', district: 'Gaya', village: 'Bodh Gaya', lat: 24.6961, lng: 84.9869, pmsma: true, name_i18n: { hi: 'पीएचसी बोधगया' } },
        { id: F.rangiaChc, type: 'CHC', name: 'CHC Rangia', state: 'AS', district: 'Kamrup', village: 'Rangia', lat: 26.4495, lng: 91.6156, pmsma: true, name_i18n: { as: 'ৰঙিয়া সামূহিক স্বাস্থ্য কেন্দ্ৰ' } },
        { id: F.koramangalaPhc, type: 'PHC', name: 'Koramangala UPHC', state: 'KA', district: 'Bengaluru', village: 'Koramangala', lat: 12.9352, lng: 77.6245, pmsma: true, name_i18n: { en: 'Koramangala UPHC' } },
        { id: F.hsrPhc, type: 'PHC', name: 'HSR Layout UPHC', state: 'KA', district: 'Bengaluru', village: 'HSR Layout', lat: 12.9121, lng: 77.6446, pmsma: true, name_i18n: { en: 'HSR Layout UPHC' } },
        { id: F.whitefieldPhc, type: 'PHC', name: 'Whitefield PHC', state: 'KA', district: 'Bengaluru', village: 'Whitefield', lat: 12.9698, lng: 77.7500, pmsma: true, name_i18n: { en: 'Whitefield PHC' } },
        { id: F.ecityPhc, type: 'PHC', name: 'Electronic City PHC', state: 'KA', district: 'Bengaluru', village: 'Electronic City', lat: 12.8456, lng: 77.6603, pmsma: true, name_i18n: { en: 'Electronic City PHC' } },
      ];
      for (const f of facilities) {
        await tx`insert into public.facilities ${tx(f)} on conflict (id) do update set ${tx(f, 'type', 'name', 'name_i18n', 'state', 'district', 'village', 'lat', 'lng', 'pmsma')}`;
      }

      // ── Single demo ASHA (Bengaluru) ──
      const ashas = [
        { id: A.selvi, phone: ashaTn, name: 'Selvi', lang: 'kn', state: 'KA', district: 'Bengaluru', village_ids: ['Koramangala', 'HSR Layout', 'Bengaluru'], phc_id: F.koramangalaPhc },
      ];
      for (const a of ashas) {
        // free the phone if a non-demo ASHA row holds it, then upsert; a changed phone drops the old login link
        await tx`delete from public.ashas where phone = ${a.phone} and id <> ${a.id}`;
        await tx`insert into public.ashas ${tx(a)}
          on conflict (id) do update set ${tx(a, 'phone', 'name', 'lang', 'state', 'district', 'village_ids', 'phc_id')},
            active = true,
            user_id = case when public.ashas.phone = excluded.phone then public.ashas.user_id end`;
      }
      // Keep only the single demo ASHA in the database.
      await tx`update public.mothers set asha_id = ${A.selvi} where asha_id is not null and asha_id <> ${A.selvi}`;
      await tx`update public.mothers set invited_by = ${A.selvi} where invited_by is not null and invited_by <> ${A.selvi}`;
      await tx`update public.alerts set asha_id = ${A.selvi} where asha_id is not null and asha_id <> ${A.selvi}`;
      await tx`delete from public.ashas where id <> ${A.selvi}`;

      // ── reset the demo mothers' activity ──
      const ids = Object.values(M);
      for (const t of ['event_log', 'sos_events', 'alerts', 'chat_messages', 'visits', 'checkins', 'mother_schemes', 'insurance',
        'checkups', 'birth_plan', 'emergency_contacts'] as const) {
        await tx`delete from ${tx('public.' + t)} where mother_id in ${tx(ids)}`;
      }

      // ── mothers ──
      for (const m of mothers) {
        const lmp = lmpFor(m.weeks, m.days ?? 0);
        const row = {
          id: m.id, phone: m.phone, name: m.name, age: m.age, lang: m.lang, state: m.state, district: m.district, village: m.village,
          lat: m.lat, lng: m.lng, lmp, edd: eddFromLmp(lmp), edd_source: m.eddSource, edd_verified: m.eddVerified,
          gravida: m.gravida, live_children: m.liveChildren, asha_id: m.asha, invited_by: m.status === 'invited' ? m.asha : null,
          rch_number: m.rch === 'registered' ? `DEMO${m.id.slice(-6)}` : null, rch_status: m.rch, status: m.status,
          facts: { state: m.state, age: m.age, gravida: m.gravida, liveChildren: m.liveChildren, ...m.facts },
          consent_version: m.status === 'invited' ? null : 'v1', consent_at: m.status === 'invited' ? null : new Date(),
          shared_phone: false, delivered_at: null,
          // Registration starts again on every seed (Door A for Lakshmi; the others count as done).
          onboarding: {}, onboarded_at: m.status === 'invited' ? null : new Date(),
          landmark_audio_url: null, mcp_photo_url: null, guardian_relation: null, guardian_consent_at: null,
        };
        await tx`delete from public.mothers where phone = ${m.phone} and id <> ${m.id}`;
        await tx`insert into public.mothers ${tx(row)}
          on conflict (id) do update set ${tx(row, ...(Object.keys(row).filter((k) => k !== 'id') as (keyof typeof row)[]))},
            user_id = case when public.mothers.phone = excluded.phone then public.mothers.user_id end`;

        for (const [kind, plan] of Object.entries(m.checkups ?? {}) as [Kind, string][]) {
          let due: IsoDate;
          let done: Date | null = null;
          if (/^\d{4}-\d{2}-\d{2}$/.test(plan)) due = plan;
          else if (plan.startsWith('overdue:')) due = addDays(today, -Number(plan.split(':')[1]));
          else {
            const week = kind in ANC_WEEK ? ANC_WEEK[kind as keyof typeof ANC_WEEK] : kind === 'TT' ? 16 : 20;
            due = addDays(lmp, week * 7);
            if (plan === 'done') done = new Date(`${due}T05:30:00Z`);
          }
          const values = done && kind.startsWith('ANC') ? { hb: 10.8, bp: '118/76', weightKg: 52 } : {};
          await tx`insert into public.checkups ${tx({
            mother_id: m.id, kind, due_date: due, done_at: done, facility_id: m.facility, values,
            verified_by: done && m.asha ? m.asha : null,
          })}`;
        }
      }

      // ── Lakshmi: contact, birth plan, insurance (demo script) ──
      await tx`insert into public.emergency_contacts ${tx([
        { mother_id: M.lakshmi, name: 'Murugan', relation: 'husband', phone: contactPhone, priority: 1 },
        { mother_id: M.kavitha, name: 'Ramesh', relation: 'husband', phone: fake(902), priority: 1 },
        { mother_id: M.rekha, name: 'Suresh', relation: 'husband', phone: fake(903), priority: 1 },
      ])}`;
      // Values are line ids where one fits (the app and the ASHA side read them in their own language).
      const plan = (mother_id: string, item: string, status: string, value: string | null) => ({ mother_id, item, status, value });
      await tx`insert into public.birth_plan ${tx([
        plan(M.lakshmi, 'transport', 'confirmed', 'plan.opt.transport.ambulance'),
        plan(M.lakshmi, 'companion', 'pending', 'onb.relation.motherInLaw'),
        plan(M.lakshmi, 'money', 'missing', null),
        plan(M.lakshmi, 'hospital', 'confirmed', 'Government Hospital, Melur'),
        plan(M.lakshmi, 'bloodDonor', 'missing', null),
        plan(M.kavitha, 'transport', 'confirmed', 'plan.opt.transport.ambulance'),
        plan(M.kavitha, 'companion', 'confirmed', 'onb.relation.husband'),
        plan(M.kavitha, 'money', 'confirmed', null),
        plan(M.kavitha, 'hospital', 'confirmed', 'Government Hospital, Melur'),
        plan(M.kavitha, 'bloodDonor', 'pending', 'plan.opt.donor.brother'),
      ])}`;
      await tx`insert into public.insurance ${tx({ mother_id: M.lakshmi, scheme: 'PMJAY', number: 'DEMO-PMJAY-0001' })}`;

      // ── open alerts for the ASHA Today views ──
      const alert = (mother_id: string, asha_id: string, type: string, severity: string, payload: object) => ({ mother_id, asha_id, type, severity, payload });
      await tx`insert into public.alerts ${tx([
        alert(M.meena, A.selvi, 'missed_checkup', 'warn', { kind: 'ANC2', dueDate: addDays(today, -8) }),
        alert(M.meena, A.selvi, 'unverified', 'info', { field: 'edd', source: 'estimate' }),
        alert(M.priya, A.selvi, 'unverified', 'info', { field: 'edd', source: 'months' }),
        alert(M.priya, A.selvi, 'rch_missing', 'info', {}),
        alert(M.geeta, A.sunita, 'rch_missing', 'info', {}),
      ])}`;

      // ── link logins that already exist (e.g. the ASHA logged in before this seed) ──
      await tx`update public.ashas a set user_id = p.id from public.profiles p
               where p.phone = a.phone and a.user_id is null and a.id in ${tx(Object.values(A))}`;
      await tx`update public.profiles p set role = 'asha' from public.ashas a where a.user_id = p.id and p.role <> 'asha'`;
      await tx`update public.mothers m set user_id = p.id from public.profiles p
               where p.phone = m.phone and m.user_id is null and p.role = 'mother' and m.id in ${tx(ids)}`;

      await loadSchemes(tx as unknown as Sql);
    });

    console.log(`Seeded for ${today} (IST):`);
    console.log('  9 facilities, 6 states of emergency numbers');
    console.log('  ASHAs: Selvi (TN, DEMO_ASHA_PHONE_TN), Sunita (UP' + (env('DEMO_ASHA_PHONE_UP') ? ', DEMO_ASHA_PHONE_UP)' : ', placeholder phone)'));
    console.log(`  10 mothers; Lakshmi = DEMO_MOTHER_PHONE, ANC-3 due ${lakshmiAnc3} at Melur PHC`);
    console.log('  5 open alerts; demo mothers\' check-ups, plan, chat, SOS and log were reset');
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
