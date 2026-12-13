import { rchTypeFromGravida, type CheckupKind, type HomeBundle, type KnownFacts, type PaperKind, type PlanItem, type RchType, type SchemeRecord } from '@janani/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveLocalizedVisitValue } from './ashaVisit.js';
import { km } from './mothers.js';

/** The rows behind Home, as the database holds them. toBundle turns them into GET /home. */
export type HomeRaw = {
  mother: {
    id: string; name: string | null; village: string | null; district: string | null; state: string | null; lang: string;
    lat: number | null; lng: number | null; edd: string | null; edd_source: HomeBundle['mother']['eddSource'];
    edd_verified: boolean; shared_phone: boolean; status?: 'invited' | 'active' | 'verified';
    rch_status: HomeBundle['mother']['rchStatus']; rch_number?: string | null; delivered_at: string | null;
    age: number | null; gravida: number | null; live_children: number | null; facts: Record<string, unknown> | null;
    mcp_photo_url: string | null; updated_at: string | null; asha_id: string | null;
  };
  asha: { id: string; name: string; phone: string; photo_url: string | null; phc_id: string | null } | null;
  facilities: { id: string; name: string; phone: string | null; pmsma: boolean; state: string; lat: number | null; lng: number | null }[];
  checkups: { id: string; kind: CheckupKind; due_date: string; done_at: string | null; facility_id: string | null; photo_urls: string[] | null; updated_at: string | null }[];
  plan: { item: PlanItem; status: 'missing' | 'pending' | 'confirmed'; value: string | null }[];
  schemes: { scheme_id: string; status: SchemeRecord }[];
  contacts: { name: string; relation: string | null; phone: string; priority: number }[];
  insurance: { scheme: string; photo_url: string | null; created_at: string }[];
  numbers: { ambulance: string; emergency: string; maternal_transport: string; health_helpline: string; women_helpline: string } | null;
};

export interface HomeStore {
  raw(motherId: string): Promise<HomeRaw | null>;
  /** Marks her own open check-up done. False when it is not hers. */
  checkupDone(motherId: string, checkupId: string): Promise<boolean>;
  setPlan(motherId: string, item: PlanItem, status: 'missing' | 'pending' | 'confirmed', value: string | null): Promise<void>;
  /** Adds a report photo to her check-up. False when it is not hers. */
  addReport(motherId: string, checkupId: string, path: string): Promise<boolean>;
  addInsurancePhoto(motherId: string, path: string): Promise<void>;
  /** Cheap ownership check for a stored paper ref (card, report photo or insurance), without the full bundle. */
  hasPaper(motherId: string, ref: string): Promise<boolean>;
  signedUrl(path: string, seconds: number): Promise<string>;
}

const PLAN_ITEMS: readonly PlanItem[] = ['transport', 'companion', 'money', 'hospital', 'bloodDonor'];
const FACT_KEYS = new Set(['state', 'rural', 'age', 'gravida', 'liveChildren', 'bpl', 'scSt', 'welfareCategory', 'govtEmployee',
  'hasBankAccount', 'hasAadhaar', 'pmjayCard', 'weeksPregnant', 'delivered', 'babyGirl']);

const DEFAULT_NUMBERS = { ambulance: '108', emergency: '112', maternalTransport: '102', healthHelpline: '104', womenHelpline: '181' };

/** Where a report gets attached when she does not say: the latest check-up she has done, else the next one. */
export function reportTarget(checkups: HomeRaw['checkups']): string | null {
  const done = checkups.filter((c) => c.done_at).sort((a, b) => b.done_at!.localeCompare(a.done_at!));
  if (done[0]) return done[0].id;
  const open = checkups.filter((c) => !c.done_at).sort((a, b) => a.due_date.localeCompare(b.due_date));
  return open[0]?.id ?? null;
}

export function toBundle(r: HomeRaw, now: Date = new Date()): HomeBundle {
  const m = r.mother;
  const facById = new Map(r.facilities.map((f) => [f.id, f]));

  // Facts: only the engine's names, plus what the record itself knows.
  const facts: KnownFacts = {};
  for (const [k, v] of Object.entries(m.facts ?? {})) if (FACT_KEYS.has(k) && v !== null && v !== undefined) (facts as Record<string, unknown>)[k] = v;
  if (m.age != null) facts.age = m.age;
  if (m.gravida != null) facts.gravida = m.gravida;
  if (m.live_children != null) facts.liveChildren = m.live_children;
  if (r.insurance.some((i) => i.scheme.toUpperCase().replace(/[^A-Z]/g, '') === 'PMJAY')) facts.pmjayCard = true;

  // Her health centre: her ASHA's PHC, else the nearest in her state.
  let fac = r.asha?.phc_id ? facById.get(r.asha.phc_id) : undefined;
  if (!fac && m.lat != null && m.lng != null) {
    const here = { lat: m.lat, lng: m.lng };
    fac = r.facilities
      .filter((f) => f.lat != null && f.lng != null && (!m.state || f.state === m.state))
      .sort((a, b) => km(here, { lat: a.lat!, lng: a.lng! }) - km(here, { lat: b.lat!, lng: b.lng! }))[0];
  }

  const plan = Object.fromEntries(PLAN_ITEMS.map((i) => {
    const row = r.plan.find((p) => p.item === i);
    const rawVal = row?.value ?? null;
    const value = i === 'hospital' ? resolveLocalizedVisitValue(m.facts, 'nearbyHospital', m.lang, rawVal) : rawVal;
    return [i, { status: row?.status ?? 'missing', value }];
  })) as HomeBundle['plan'];

  const papers: HomeBundle['papers'] = [];
  if (m.mcp_photo_url) papers.push({ ref: m.mcp_photo_url, kind: 'card', at: m.updated_at ?? now.toISOString() });
  for (const c of r.checkups) for (const p of c.photo_urls ?? []) papers.push({ ref: p, kind: 'report', at: c.updated_at ?? c.done_at ?? now.toISOString(), label: c.kind });
  for (const i of r.insurance) if (i.photo_url) papers.push({ ref: i.photo_url, kind: 'insurance', at: i.created_at, label: i.scheme });
  papers.sort((a, b) => b.at.localeCompare(a.at));

  const rchType: RchType | null =
    m.facts?.rchType === 'new' || m.facts?.rchType === 'existing'
      ? m.facts.rchType
      : m.rch_number && m.gravida != null
        ? rchTypeFromGravida(m.gravida)
        : null;
  const sortedContacts = [...r.contacts].sort((a, b) => a.priority - b.priority).map(({ name, relation, phone }, idx) => ({
    name: idx === 0 ? (resolveLocalizedVisitValue(m.facts, 'emergencyContactName', m.lang, name) ?? name) : name,
    relation,
    phone,
  }));

  const n = r.numbers;
  return {
    v: 1,
    at: now.toISOString(),
    mother: {
      id: m.id, name: m.name, village: m.village, district: m.district, state: m.state, lang: m.lang,
      edd: m.edd, eddSource: m.edd_source, eddVerified: m.edd_verified, sharedPhone: m.shared_phone,
      status: m.status ?? (m.edd_verified ? 'verified' : 'active'),
      rchStatus: m.rch_status, rchNumber: m.rch_number ?? null, rchType, gravida: m.gravida,
      deliveredAt: m.delivered_at, facts,
    },
    asha: r.asha && { id: r.asha.id, name: r.asha.name, phone: r.asha.phone, photoUrl: r.asha.photo_url },
    facility: fac ? { name: fac.name, phone: fac.phone, pmsma: fac.pmsma } : null,
    checkups: r.checkups.map((c) => ({
      id: c.id, kind: c.kind, dueDate: c.due_date, doneAt: c.done_at ? c.done_at.slice(0, 10) : null,
      ...(c.facility_id && facById.get(c.facility_id) ? { facilityName: facById.get(c.facility_id)!.name } : {}),
    })),
    plan,
    schemes: Object.fromEntries(r.schemes.map((s) => [s.scheme_id, s.status])),
    contacts: sortedContacts,
    papers,
    numbers: n
      ? { ambulance: n.ambulance, emergency: n.emergency, maternalTransport: n.maternal_transport, healthHelpline: n.health_helpline, womenHelpline: n.women_helpline }
      : DEFAULT_NUMBERS,
  };
}

/** Paper kinds and where each is stored. */
export const PAPER_KINDS: readonly PaperKind[] = ['card', 'report', 'insurance'];

function must<T>(r: { data: T; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
}

export function supabaseHomeStore(db: SupabaseClient): HomeStore {
  let facCache: { at: number; rows: HomeRaw['facilities'] } | null = null;
  const facilities = async () => {
    if (facCache && Date.now() - facCache.at < 10 * 60_000) return facCache.rows;
    const rows = must(await db.from('facilities').select('id, name, phone, pmsma, state, lat, lng'), 'facilities') as HomeRaw['facilities'];
    facCache = { at: Date.now(), rows };
    return rows;
  };

  return {
    async raw(motherId) {
      const mother = must(await db.from('mothers').select(
        'id, name, village, district, state, lang, lat, lng, edd, edd_source, edd_verified, shared_phone, status, rch_status, rch_number, delivered_at, ' +
        'age, gravida, live_children, facts, mcp_photo_url, updated_at, asha_id',
      ).eq('id', motherId).maybeSingle(), 'mother') as HomeRaw['mother'] | null;
      if (!mother) return null;
      const [asha, facs, checkups, plan, schemes, contacts, insurance, numbers] = await Promise.all([
        mother.asha_id
          ? db.from('ashas').select('id, name, phone, photo_url, phc_id').eq('id', mother.asha_id).eq('active', true).maybeSingle().then((r) => must(r, 'asha'))
          : Promise.resolve(null),
        facilities(),
        db.from('checkups').select('id, kind, due_date, done_at, facility_id, photo_urls, updated_at').eq('mother_id', motherId).order('due_date').then((r) => must(r, 'checkups')),
        db.from('birth_plan').select('item, status, value').eq('mother_id', motherId).then((r) => must(r, 'plan')),
        db.from('mother_schemes').select('scheme_id, status').eq('mother_id', motherId).then((r) => must(r, 'schemes')),
        db.from('emergency_contacts').select('name, relation, phone, priority').eq('mother_id', motherId).then((r) => must(r, 'contacts')),
        db.from('insurance').select('scheme, photo_url, created_at').eq('mother_id', motherId).then((r) => must(r, 'insurance')),
        mother.state
          ? db.from('state_numbers').select('ambulance, emergency, maternal_transport, health_helpline, women_helpline').eq('state', mother.state).maybeSingle().then((r) => must(r, 'numbers'))
          : Promise.resolve(null),
      ]);
      return {
        mother, asha: asha as HomeRaw['asha'], facilities: facs, checkups: (checkups ?? []) as HomeRaw['checkups'],
        plan: (plan ?? []) as HomeRaw['plan'], schemes: (schemes ?? []) as HomeRaw['schemes'],
        contacts: (contacts ?? []) as HomeRaw['contacts'], insurance: (insurance ?? []) as HomeRaw['insurance'],
        numbers: numbers as HomeRaw['numbers'],
      };
    },
    async checkupDone(motherId, checkupId) {
      const rows = must(await db.from('checkups').update({ done_at: new Date().toISOString() })
        .eq('id', checkupId).eq('mother_id', motherId).is('done_at', null).select('id'), 'checkup done');
      if (rows?.length) return true;
      // Already done counts as success (a second tap, or the outbox replaying it).
      const mine = must(await db.from('checkups').select('id').eq('id', checkupId).eq('mother_id', motherId).maybeSingle(), 'checkup');
      return !!mine;
    },
    async setPlan(motherId, item, status, value) {
      must(await db.from('birth_plan').upsert({ mother_id: motherId, item, status, value, updated_at: new Date().toISOString() }), 'plan');
    },
    async addReport(motherId, checkupId, path) {
      const c = must(await db.from('checkups').select('photo_urls').eq('id', checkupId).eq('mother_id', motherId).maybeSingle(), 'checkup');
      if (!c) return false;
      must(await db.from('checkups').update({ photo_urls: [...((c as { photo_urls: string[] | null }).photo_urls ?? []), path] }).eq('id', checkupId), 'report');
      return true;
    },
    async addInsurancePhoto(motherId, path) {
      const row = must(await db.from('insurance').select('id').eq('mother_id', motherId).order('created_at').limit(1).maybeSingle(), 'insurance');
      if (row) must(await db.from('insurance').update({ photo_url: path }).eq('id', (row as { id: string }).id), 'insurance photo');
      else must(await db.from('insurance').insert({ mother_id: motherId, scheme: 'OTHER', photo_url: path }), 'insurance photo');
    },
    async hasPaper(motherId, ref) {
      const card = await db.from('mothers').select('id').eq('id', motherId).eq('mcp_photo_url', ref).maybeSingle();
      if (card.error) throw new Error(`paper card: ${card.error.message}`);
      if (card.data) return true;
      const rep = await db.from('checkups').select('id').eq('mother_id', motherId).contains('photo_urls', [ref]).limit(1).maybeSingle();
      if (rep.error) throw new Error(`paper report: ${rep.error.message}`);
      if (rep.data) return true;
      const ins = await db.from('insurance').select('id').eq('mother_id', motherId).eq('photo_url', ref).maybeSingle();
      if (ins.error) throw new Error(`paper insurance: ${ins.error.message}`);
      return !!ins.data;
    },
    async signedUrl(path, seconds) {
      const r = must(await db.storage.from('papers').createSignedUrl(path, seconds), 'signed url');
      return (r as { signedUrl: string }).signedUrl;
    },
  };
}
