import type { SupabaseClient } from '@supabase/supabase-js';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type Deps } from '../src/app.js';
import { loadConfig } from '../src/env.js';
import type { AuthUser } from '../src/lib/auth.js';
import { unauthorized } from '../src/lib/errors.js';
import { toBundle, type HomeRaw } from '../src/services/home.js';

const ASHA_ID = '00000000-0000-4000-8000-0000000000a1';
const MOTHER_ID = '00000000-0000-4000-8000-0000000000m1'.replace('m', 'b');
const OTHER_MOTHER_ID = '00000000-0000-4000-8000-0000000000b2';
const AUTH = { authorization: 'Bearer asha-token-1234567890' };

const ashaUser: AuthUser = { id: 'u-asha', role: 'asha', lang: 'ta', ashaId: ASHA_ID, motherId: null };

type FakeDbState = {
  ashas: Record<string, unknown>[];
  mothers: Record<string, unknown>[];
  birth_plan: Record<string, unknown>[];
  emergency_contacts: Record<string, unknown>[];
  visits: Record<string, unknown>[];
  checkups: Record<string, unknown>[];
  alerts: Record<string, unknown>[];
  chat_messages: Record<string, unknown>[];
  mother_schemes: Record<string, unknown>[];
  sos_events: Record<string, unknown>[];
  checkins: Record<string, unknown>[];
};

function makeFakeDb(initial?: Partial<FakeDbState>): { db: SupabaseClient; state: FakeDbState } {
  const state: FakeDbState = {
    ashas: [{ id: ASHA_ID, name: 'Selvi', lang: 'ta', phc_id: null, district: 'Madurai', village_ids: [] }],
    mothers: [
      {
        id: MOTHER_ID,
        asha_id: ASHA_ID,
        name: 'Priya',
        age: 24,
        village: 'Melur',
        lang: 'hi',
        phone: '+919876500001',
        edd: '2027-04-01',
        edd_verified: false,
        status: 'active',
        rch_status: 'none',
        rch_number: null,
        gravida: null,
        live_children: null,
        facts: { bpl: true },
        consent_at: '2026-12-01T00:00:00Z',
      },
      {
        id: OTHER_MOTHER_ID,
        asha_id: '00000000-0000-4000-8000-0000000000a9',
        name: 'Other',
        lang: 'en',
        phone: '+919876500002',
        status: 'active',
        rch_status: 'none',
        facts: {},
      },
    ],
    birth_plan: [],
    emergency_contacts: [],
    visits: [],
    checkups: [],
    alerts: [],
    chat_messages: [],
    mother_schemes: [],
    sos_events: [],
    checkins: [],
    ...initial,
  };

  function query(table: keyof FakeDbState) {
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let payload: Record<string, unknown> | null = null;
    const filters: ((row: Record<string, unknown>) => boolean)[] = [];
    let singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

    const exec = async () => {
      const rows = state[table];
      if (op === 'insert' && payload) {
        const created = { id: `${table}-${rows.length + 1}`, ...payload };
        rows.push(created);
        return { data: singleMode !== 'none' ? created : [created], error: null };
      }
      if (op === 'upsert' && payload) {
        const idx =
          table === 'birth_plan'
            ? rows.findIndex((r) => r.mother_id === payload!.mother_id && r.item === payload!.item)
            : -1;
        if (idx >= 0) rows[idx] = { ...rows[idx], ...payload };
        else rows.push({ ...payload });
        return { data: [payload], error: null };
      }
      if (op === 'update' && payload) {
        const updated: Record<string, unknown>[] = [];
        for (let i = 0; i < rows.length; i++) {
          if (filters.every((f) => f(rows[i]!))) {
            rows[i] = { ...rows[i], ...payload };
            updated.push(rows[i]!);
          }
        }
        return { data: singleMode !== 'none' ? (updated[0] ?? null) : updated, error: null };
      }
      const matched = rows.filter((r) => filters.every((f) => f(r)));
      if (singleMode === 'single' || singleMode === 'maybeSingle') {
        return { data: matched[0] ?? null, error: null };
      }
      return { data: matched, error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      insert: (p: Record<string, unknown>) => { op = 'insert'; payload = p; return builder; },
      upsert: (p: Record<string, unknown>) => { op = 'upsert'; payload = p; return builder; },
      update: (p: Record<string, unknown>) => { op = 'update'; payload = p; return builder; },
      eq: (col: string, val: unknown) => { filters.push((r) => r[col] === val); return builder; },
      neq: (col: string, val: unknown) => { filters.push((r) => r[col] !== val); return builder; },
      in: (col: string, vals: unknown[]) => { filters.push((r) => vals.includes(r[col])); return builder; },
      is: (col: string, val: unknown) => { filters.push((r) => (r[col] ?? null) === val); return builder; },
      order: () => builder,
      limit: () => builder,
      single: () => { singleMode = 'single'; return exec(); },
      maybeSingle: () => { singleMode = 'maybeSingle'; return exec(); },
      then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) => exec().then(resolve, reject),
    };
    return builder;
  }

  const db = { from: (t: keyof FakeDbState) => query(t) } as unknown as SupabaseClient;
  return { db, state };
}

let app: FastifyInstance;
afterEach(async () => { await app?.close(); });

async function makeApp(opts: {
  dbState?: Partial<FakeDbState>;
  claude?: Deps['claude'];
  sarvam?: Partial<Deps['sarvam']>;
  user?: AuthUser;
} = {}) {
  const { config } = loadConfig({ NODE_ENV: 'test', JOBS_SECRET: 'jobs-secret-123456' });
  const { db, state } = makeFakeDb(opts.dbState);
  const events: string[] = [];
  const translations: string[] = [];

  app = await buildApp(config, [], {
    db,
    authenticate: async (req) => {
      if (req.headers.authorization !== AUTH.authorization) throw unauthorized();
      req.user = opts.user ?? ashaUser;
    },
    events: { record: async (e) => { events.push(e.kind); return null; } },
    claude: opts.claude !== undefined ? opts.claude : {
      ask: async () => ({ faq: null, escalate: false, category: 'unknown' }),
      answerScheme: async () => ({ reply: '', handoffToAsha: false }),
      summarize: async (n) => n.join(' '),
      extractOnboarding: async () => ({ name: null, months: null, phone: null }),
      extractAshaVisit: async (transcript, o) => {
        if (o?.mode === 'followup') return { nearbyHospital: 'மதுரை அரசு மருத்துவமனை' };
        if (o?.mode === 'correction') return { emergencyContactPhone: '+91 99887 76655' };
        if (transcript.includes('partial')) {
          return {
            rchNumber: 'RCH १234 5678 9012',
            emergencyContactName: 'முருகன்',
            emergencyContactPhone: '+91 98765-43210',
            nearbyHospital: null,
            gravida: 1,
          };
        }
        return {
          rchNumber: '१२३४५६७८९०१२',
          emergencyContactName: 'முருகன்',
          emergencyContactPhone: '09876543210',
          nearbyHospital: 'மேலூர் அரசு ஆஸ்பத்திரி',
          gravida: 2,
        };
      },
      translate: async (text, from, to) => {
        translations.push(`claude:${from}>${to}:${text}`);
        return `[claude-${to}] ${text}`;
      },
    },
    sarvam: {
      models: { stt: 'saaras:v3', tts: 'bulbul:v4-flash', speaker: 'roopa_hi_companion', translate: 'sarvam-translate:v1' },
      speakerFor: () => 'roopa_hi_companion',
      stt: async () => ({ text: '', lang: 'ta' }),
      tts: async () => new Uint8Array([1]),
      translate: async (text, from, to) => {
        translations.push(`sarvam:${from}>${to}:${text}`);
        return `[sarvam-${to}] ${text}`;
      },
      ...opts.sarvam,
    },
  });

  return { state, events, translations };
}

describe('POST /asha/mothers/:id/visit-extract', () => {
  it('translates transcript to English first, extracts and normalizes ASCII RCH digits, 10-digit phone, and derives rchType', async () => {
    const { translations } = await makeApp();
    const res = await app.inject({
      method: 'POST',
      url: `/asha/mothers/${MOTHER_ID}/visit-extract`,
      headers: AUTH,
      payload: { transcript: 'RCH 123456789012, 09876543210, மேலூர் அரசு ஆஸ்பத்திரி, இரண்டாவது கர்ப்பம்', lang: 'ta' },
    });
    expect(res.statusCode).toBe(200);
    expect(translations).toContain('sarvam:ta>en:RCH 123456789012, 09876543210, மேலூர் அரசு ஆஸ்பத்திரி, இரண்டாவது கர்ப்பம்');
    expect(res.json()).toMatchObject({
      extracted: {
        rchNumber: '123456789012',
        emergencyContactName: 'முருகன்',
        emergencyContactPhone: '9876543210',
        nearbyHospital: 'மேலூர் அரசு ஆஸ்பத்திரி',
        gravida: 2,
        rchType: 'existing',
      },
      missingFields: [],
      capturedFields: ['rchNumber', 'emergencyContactPhone', 'nearbyHospital', 'gravida'],
      filledFields: ['rchNumber', 'emergencyContactPhone', 'nearbyHospital', 'gravida'],
      englishTranscript: '[sarvam-en] RCH 123456789012, 09876543210, மேலூர் அரசு ஆஸ்பத்திரி, இரண்டாவது கர்ப்பம்',
    });
  });

  it('supports partial-merge follow-up and voice field-correction patches', async () => {
    await makeApp();
    const first = await app.inject({
      method: 'POST',
      url: `/asha/mothers/${MOTHER_ID}/visit-extract`,
      headers: AUTH,
      payload: { transcript: 'partial visit note', lang: 'ta', mode: 'initial' },
    });
    expect(first.statusCode).toBe(200);
    const body1 = first.json();
    expect(body1.extracted.rchNumber).toBe('123456789012');
    expect(body1.extracted.rchType).toBe('new');
    expect(body1.missingFields).toEqual(['nearbyHospital']);

    const followup = await app.inject({
      method: 'POST',
      url: `/asha/mothers/${MOTHER_ID}/visit-extract`,
      headers: AUTH,
      payload: { transcript: 'மதுரை அரசு மருத்துவமனை', lang: 'ta', mode: 'followup', existing: body1.extracted },
    });
    expect(followup.statusCode).toBe(200);
    const body2 = followup.json();
    expect(body2.missingFields).toEqual([]);
    expect(body2.filledFields).toEqual(['nearbyHospital']);
    expect(body2.extracted.nearbyHospital).toBe('மதுரை அரசு மருத்துவமனை');

    const patch = await app.inject({
      method: 'POST',
      url: `/asha/mothers/${MOTHER_ID}/visit-extract`,
      headers: AUTH,
      payload: { transcript: 'change phone to 9988776655', lang: 'ta', mode: 'correction', existing: body2.extracted },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().extracted.emergencyContactPhone).toBe('9988776655');
    expect(patch.json().extracted.rchNumber).toBe('123456789012');
  });

  it('falls back to deterministic extractor when Claude is unavailable and enforces ownership', async () => {
    await makeApp({ claude: null });
    const res = await app.inject({
      method: 'POST',
      url: `/asha/mothers/${MOTHER_ID}/visit-extract`,
      headers: AUTH,
      payload: { transcript: 'RCH 998877665544 phone 9876543210 first pregnancy', lang: 'en' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().extracted).toMatchObject({
      rchNumber: '998877665544',
      emergencyContactPhone: '9876543210',
      gravida: 1,
      rchType: 'new',
    });

    const other = await app.inject({
      method: 'POST',
      url: `/asha/mothers/${OTHER_MOTHER_ID}/visit-extract`,
      headers: AUTH,
      payload: { transcript: 'RCH 12345678', lang: 'en' },
    });
    expect(other.statusCode).toBe(404);
  });
});

describe('POST /asha/mothers/:id/close (kind: verify_visit)', () => {
  it('translates hospital & emergency contact across languages (ta -> hi) and persists across all 4 tables', async () => {
    const { state, events, translations } = await makeApp();
    const res = await app.inject({
      method: 'POST',
      url: `/asha/mothers/${MOTHER_ID}/close`,
      headers: AUTH,
      payload: {
        kind: 'verify_visit',
        rchNumber: 'RCH 1234 5678 9012',
        emergencyContactName: 'முருகன்',
        emergencyContactPhone: '9876543210',
        nearbyHospital: 'மேலூர் அரசு ஆஸ்பத்திரி',
        gravida: 1,
        noteText: 'Met Priya at home',
        ashaLang: 'ta',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      ok: true,
      status: 'verified',
      rchNumber: '123456789012',
      rchType: 'new',
      gravida: 1,
      emergencyContactPhone: '+919876543210',
      motherNearbyHospital: '[sarvam-hi] மேலூர் அரசு ஆஸ்பத்திரி',
      motherEmergencyContactName: '[sarvam-hi] முருகன்',
    });
    expect(translations).toEqual(
      expect.arrayContaining([
        'sarvam:ta>hi:மேலூர் அரசு ஆஸ்பத்திரி',
        'sarvam:ta>hi:முருகன்',
      ]),
    );
    expect(events).toContain('asha.verify_visit');

    // Verify all 4 DB tables updated accurately
    const m = state.mothers.find((x) => x.id === MOTHER_ID)!;
    expect(m).toMatchObject({
      rch_number: '123456789012',
      rch_status: 'registered',
      gravida: 1,
      status: 'verified',
      edd_verified: true,
    });
    expect((m.facts as Record<string, unknown>).rchType).toBe('new');
    expect((m.facts as Record<string, unknown>).visitI18n).toEqual({
      nearbyHospital: { ta: 'மேலூர் அரசு ஆஸ்பத்திரி', hi: '[sarvam-hi] மேலூர் அரசு ஆஸ்பத்திரி' },
      emergencyContactName: { ta: 'முருகன்', hi: '[sarvam-hi] முருகன்' },
    });

    expect(state.birth_plan).toEqual([
      expect.objectContaining({
        mother_id: MOTHER_ID,
        item: 'hospital',
        status: 'confirmed',
        value: '[sarvam-hi] மேலூர் அரசு ஆஸ்பத்திரி',
      }),
    ]);
    expect(state.emergency_contacts).toEqual([
      expect.objectContaining({
        mother_id: MOTHER_ID,
        name: '[sarvam-hi] முருகன்',
        phone: '+919876543210',
        priority: 1,
      }),
    ]);
    expect(state.visits).toHaveLength(1);

    // Dual-view sync: GET /asha/today renders Tamil for ASHA, toBundle renders Hindi for Mother
    const todayRes = await app.inject({ method: 'GET', url: '/asha/today', headers: AUTH });
    expect(todayRes.statusCode).toBe(200);
    const ashaMother = todayRes.json().mothers.find((x: { id: string }) => x.id === MOTHER_ID);
    expect(ashaMother).toMatchObject({
      status: 'verified',
      rchNumber: '123456789012',
      rchType: 'new',
      nearbyHospital: 'மேலூர் அரசு ஆஸ்பத்திரி',
      primaryContact: { name: 'முருகன்', phone: '+919876543210' },
    });

    const bundle = toBundle({
      mother: {
        id: MOTHER_ID,
        name: 'Priya',
        village: 'Melur',
        district: 'Madurai',
        state: 'TN',
        lang: 'hi',
        lat: null,
        lng: null,
        edd: '2027-04-01',
        edd_source: 'months',
        edd_verified: true,
        shared_phone: false,
        status: 'verified',
        rch_status: 'registered',
        rch_number: '123456789012',
        delivered_at: null,
        age: 24,
        gravida: 1,
        live_children: 0,
        facts: m.facts as Record<string, unknown>,
        mcp_photo_url: null,
        updated_at: null,
        asha_id: ASHA_ID,
      },
      asha: { id: ASHA_ID, name: 'Selvi', phone: '+919999900002', photo_url: null, phc_id: null },
      facilities: [],
      checkups: [],
      plan: [{ item: 'hospital', status: 'confirmed', value: '[sarvam-hi] மேலூர் அரசு ஆஸ்பத்திரி' }],
      schemes: [],
      contacts: [{ name: '[sarvam-hi] முருகன்', relation: null, phone: '+919876543210', priority: 1 }],
      insurance: [],
      numbers: null,
    } as HomeRaw);

    expect(bundle.mother).toMatchObject({
      status: 'verified',
      rchNumber: '123456789012',
      rchType: 'new',
      gravida: 1,
    });
    expect(bundle.plan.hospital).toEqual({ status: 'confirmed', value: '[sarvam-hi] மேலூர் அரசு ஆஸ்பத்திரி' });
    expect(bundle.contacts[0]).toMatchObject({ name: '[sarvam-hi] முருகன்', phone: '+919876543210' });
  });

  it('falls back to Claude translate when Sarvam fails and updates existing priority-1 contact in place', async () => {
    const { state, translations } = await makeApp({
      dbState: {
        emergency_contacts: [
          { id: 'ec-1', mother_id: MOTHER_ID, name: 'Old Name', phone: '+919000000000', priority: 1 },
        ],
      },
      sarvam: {
        translate: async () => {
          throw new Error('sarvam down');
        },
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: `/asha/mothers/${MOTHER_ID}/close`,
      headers: AUTH,
      payload: {
        kind: 'verify_visit',
        rchNumber: '556677889900',
        emergencyContactPhone: '+919123456789',
        nearbyHospital: 'District Hospital',
        gravida: 3,
        ashaLang: 'ta',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      rchType: 'existing',
      motherNearbyHospital: '[claude-hi] District Hospital',
    });
    expect(translations).toEqual(
      expect.arrayContaining([
        'claude:ta>hi:District Hospital',
      ]),
    );
    // Updated existing row instead of duplicating
    expect(state.emergency_contacts).toHaveLength(1);
    expect(state.emergency_contacts[0]).toMatchObject({
      id: 'ec-1',
      phone: '+919123456789',
    });
  });

  it('translates Hindi mother name, village, and unread chat snippet into Tamil on GET /asha/today', async () => {
    const { translations } = await makeApp({
      dbState: {
        mothers: [
          {
            id: MOTHER_ID,
            asha_id: ASHA_ID,
            name: 'प्रिया',
            age: 24,
            village: 'रामपुर',
            lang: 'hi',
            phone: '+919876500001',
            edd: '2027-04-01',
            edd_verified: false,
            status: 'active',
            rch_status: 'none',
            rch_number: null,
            gravida: null,
            live_children: null,
            facts: {},
            consent_at: '2026-12-01T00:00:00Z',
          },
        ],
        chat_messages: [
          {
            id: 'msg-1',
            mother_id: MOTHER_ID,
            sender_role: 'mother',
            orig_lang: 'hi',
            orig_text: 'मुझे दर्द हो रहा है',
            // Simulate poisoned translation from earlier failed Claude call
            translations: { hi: 'मुझे दर्द हो रहा है', ta: 'मुझे दर्द हो रहा है' },
            read_at: null,
            created_at: '2026-12-13T07:00:00Z',
          },
        ],
      },
    });

    const res = await app.inject({ method: 'GET', url: '/asha/today?lang=ta', headers: AUTH });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.mothers[0]).toMatchObject({
      name: '[sarvam-ta] प्रिया',
      village: '[sarvam-ta] रामपुर',
    });
    expect(body.unreadChats[0]).toMatchObject({
      name: '[sarvam-ta] प्रिया',
      lastText: '[sarvam-ta] मुझे दर्द हो रहा है',
    });
    expect(translations).toEqual(
      expect.arrayContaining([
        'sarvam:hi>ta:प्रिया',
        'sarvam:hi>ta:रामपुर',
        'sarvam:hi>ta:मुझे दर्द हो रहा है',
      ]),
    );
  });
});
