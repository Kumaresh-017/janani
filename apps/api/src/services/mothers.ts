import type { SupabaseClient } from '@supabase/supabase-js';

/** The columns onboarding reads and writes (supabase/migrations: mothers). */
export type MotherRow = {
  id: string;
  user_id: string | null;
  phone: string | null;
  name: string | null;
  lang: string;
  state: string | null;
  district: string | null;
  village: string | null;
  lat: number | null;
  lng: number | null;
  lmp: string | null;
  edd: string | null;
  edd_source: 'card' | 'lmp_month' | 'months' | 'estimate' | null;
  edd_verified: boolean;
  gravida: number | null;
  asha_id: string | null;
  invited_by: string | null;
  rch_status: 'none' | 'applied' | 'registered';
  mcp_photo_url: string | null;
  landmark_audio_url: string | null;
  shared_phone: boolean;
  consent_version: string | null;
  consent_at: string | null;
  guardian_relation: string | null;
  guardian_consent_at: string | null;
  status: 'invited' | 'active' | 'verified';
  onboarding: Record<string, unknown>;
  onboarded_at: string | null;
};

const MOTHER_COLS =
  'id, user_id, phone, name, lang, state, district, village, lat, lng, lmp, edd, edd_source, edd_verified, gravida, ' +
  'asha_id, invited_by, rch_status, mcp_photo_url, landmark_audio_url, shared_phone, consent_version, consent_at, ' +
  'guardian_relation, guardian_consent_at, status, onboarding, onboarded_at';

export type AshaCard = { id: string; name: string; photoUrl: string | null; village: string | null; phcId: string | null; distanceKm: number | null };
export type Place = { village: string; district: string | null; state: string; distanceKm: number };
export type ContactRow = { id: string; name: string; relation: string | null; phone: string; priority: number };
export type NewAlert = { motherId: string; ashaId: string | null; type: 'unverified'; severity: 'info' | 'warn'; payload: Record<string, unknown> };

/** Everything onboarding needs from the database and storage, so routes can be tested with a fake. */
export interface MotherStore {
  profile(userId: string): Promise<{ phone: string | null; lang: string } | null>;
  setProfileLang(userId: string, lang: string): Promise<void>;
  byUser(userId: string): Promise<MotherRow | null>;
  create(row: Partial<MotherRow> & { user_id: string; phone: string | null }): Promise<MotherRow>;
  update(id: string, patch: Partial<MotherRow>): Promise<MotherRow>;
  asha(id: string): Promise<AshaCard | null>;
  ashasNear(q: { state: string | null; lat: number | null; lng: number | null }): Promise<AshaCard[]>;
  placeNear(lat: number, lng: number): Promise<Place | null>;
  contacts(motherId: string): Promise<ContactRow[]>;
  addContact(motherId: string, c: { name: string; relation: string; phone: string; priority: number }): Promise<{ id: string }>;
  markContactNotified(id: string): Promise<void>;
  checkupCount(motherId: string): Promise<number>;
  addCheckups(motherId: string, list: { kind: string; dueDate: string; facilityId: string | null }[]): Promise<void>;
  addAlert(a: NewAlert): Promise<void>;
  putFile(bucket: 'voice' | 'papers', path: string, bytes: Buffer, mime: string): Promise<void>;
}

export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** A village counts as "here" within this distance of a facility in it. */
export const PLACE_RADIUS_KM = 25;

function must<T>(r: { data: T; error: { message: string } | null }, what: string): T;
function must<T>(r: { data: T | null; error: { message: string } | null }, what: string, required: true): T;
function must<T>(r: { data: T | null; error: { message: string } | null }, what: string, required = false): T | null {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  if (required && r.data == null) throw new Error(`${what}: no data`);
  return r.data;
}

export function supabaseMotherStore(db: SupabaseClient): MotherStore {
  type Fac = { id: string; village: string | null; name: string; district: string | null; state: string; lat: number | null; lng: number | null };
  let facilities: { at: number; rows: Fac[] } | null = null;
  const facs = async () => {
    if (facilities && Date.now() - facilities.at < 10 * 60_000) return facilities.rows;
    const rows = must(await db.from('facilities').select('id, name, village, district, state, lat, lng'), 'facilities', true) as Fac[];
    facilities = { at: Date.now(), rows };
    return rows;
  };

  return {
    async profile(userId) {
      return must(await db.from('profiles').select('phone, lang').eq('id', userId).maybeSingle(), 'profile');
    },
    async setProfileLang(userId, lang) {
      must(await db.from('profiles').update({ lang }).eq('id', userId), 'profile lang');
    },
    async byUser(userId) {
      return must(await db.from('mothers').select(MOTHER_COLS).eq('user_id', userId).maybeSingle(), 'mother') as MotherRow | null;
    },
    async create(row) {
      return must(await db.from('mothers').insert(row).select(MOTHER_COLS).single(), 'create mother') as unknown as MotherRow;
    },
    async update(id, patch) {
      return must(await db.from('mothers').update(patch).eq('id', id).select(MOTHER_COLS).single(), 'update mother') as unknown as MotherRow;
    },
    async asha(id) {
      const a = must(await db.from('ashas').select('id, name, photo_url, village_ids, phc_id').eq('id', id).eq('active', true).maybeSingle(), 'asha');
      return a ? { id: a.id, name: a.name, photoUrl: a.photo_url, village: a.village_ids?.[0] ?? null, phcId: a.phc_id, distanceKm: null } : null;
    },
    async ashasNear({ state, lat, lng }) {
      let q = db.from('ashas').select('id, name, photo_url, village_ids, phc_id, state').eq('active', true);
      if (state) q = q.eq('state', state);
      const rows = must(await q.limit(50), 'ashas near', true);
      const byId = new Map((await facs()).map((f) => [f.id, f]));
      return rows
        .map((a) => {
          const f = a.phc_id ? byId.get(a.phc_id) : undefined;
          const d = lat != null && lng != null && f?.lat != null && f.lng != null ? km({ lat, lng }, { lat: f.lat, lng: f.lng }) : null;
          return { id: a.id, name: a.name, photoUrl: a.photo_url, village: a.village_ids?.[0] ?? null, phcId: a.phc_id, distanceKm: d };
        })
        .filter((a) => a.distanceKm == null || a.distanceKm < 60)
        .sort((x, y) => (x.distanceKm ?? 1e9) - (y.distanceKm ?? 1e9))
        .slice(0, 6);
    },
    async placeNear(lat, lng) {
      let best: Place | null = null;
      for (const f of await facs()) {
        if (f.lat == null || f.lng == null) continue;
        const d = km({ lat, lng }, { lat: f.lat, lng: f.lng });
        if (d <= PLACE_RADIUS_KM && (!best || d < best.distanceKm)) {
          best = { village: f.village ?? f.name, district: f.district, state: f.state, distanceKm: Math.round(d * 10) / 10 };
        }
      }
      return best;
    },
    async contacts(motherId) {
      return must(await db.from('emergency_contacts').select('id, name, relation, phone, priority').eq('mother_id', motherId).order('priority'), 'contacts', true);
    },
    async addContact(motherId, c) {
      return must(await db.from('emergency_contacts').insert({ mother_id: motherId, ...c }).select('id').single(), 'add contact', true);
    },
    async markContactNotified(id) {
      must(await db.from('emergency_contacts').update({ notified_at: new Date().toISOString() }).eq('id', id), 'contact notified');
    },
    async checkupCount(motherId) {
      const r = await db.from('checkups').select('id', { count: 'exact', head: true }).eq('mother_id', motherId);
      if (r.error) throw new Error(`checkups: ${r.error.message}`);
      return r.count ?? 0;
    },
    async addCheckups(motherId, list) {
      if (!list.length) return;
      must(await db.from('checkups').insert(list.map((c) => ({ mother_id: motherId, kind: c.kind, due_date: c.dueDate, facility_id: c.facilityId }))), 'add checkups');
    },
    async addAlert(a) {
      must(await db.from('alerts').insert({ mother_id: a.motherId, asha_id: a.ashaId, type: a.type, severity: a.severity, payload: a.payload }), 'add alert');
    },
    async putFile(bucket, path, bytes, mime) {
      must(await db.storage.from(bucket).upload(path, bytes, { contentType: mime, upsert: true }), `upload ${bucket}`);
    },
  };
}
