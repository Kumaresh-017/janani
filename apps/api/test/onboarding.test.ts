import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/env.js';
import type { AuthUser } from '../src/lib/auth.js';
import { unauthorized } from '../src/lib/errors.js';
import { applyAnswer } from '../src/routes/onboarding.js';
import type { ContactRow, MotherRow, MotherStore, NewAlert } from '../src/services/mothers.js';
import type { Sms } from '../src/services/twilio.js';

const SELVI = '00000000-0000-4000-8000-000000000201';
const blank = (over: Partial<MotherRow>): MotherRow => ({
  id: 'm-new', user_id: 'u1', phone: '+919999900009', name: null, lang: 'en', state: null, district: null, village: null,
  lat: null, lng: null, lmp: null, edd: null, edd_source: null, edd_verified: false, gravida: null, asha_id: null, invited_by: null,
  rch_status: 'none', mcp_photo_url: null, landmark_audio_url: null, shared_phone: false, consent_version: null, consent_at: null,
  guardian_relation: null, guardian_consent_at: null, status: 'active', onboarding: {}, onboarded_at: null, ...over,
});
const lakshmi = () => blank({
  id: 'm-lakshmi', phone: '+919999900001', name: 'Lakshmi', lang: 'ta', state: 'TN', district: 'Madurai', village: 'Melur',
  lmp: '2026-06-04', edd: '2027-03-11', edd_source: 'card', edd_verified: true, gravida: 2, asha_id: SELVI, invited_by: SELVI,
  rch_status: 'registered', status: 'invited',
});

function memoryStore(seed: MotherRow | null, contacts: ContactRow[] = []) {
  const s = {
    mother: seed,
    contacts: [...contacts],
    alerts: [] as NewAlert[],
    checkups: [] as { kind: string; dueDate: string }[],
    files: [] as string[],
    bodies: [] as Buffer[],
  };
  const store: MotherStore = {
    profile: async () => ({ phone: s.mother?.phone ?? '+919999900009', lang: 'en' }),
    setProfileLang: async () => {},
    byUser: async (u) => (s.mother?.user_id === u ? { ...s.mother } : null),
    create: async (row) => (s.mother = blank({ ...row, id: 'm-new' })),
    update: async (_id, patch) => (s.mother = { ...s.mother!, ...patch }),
    asha: async (id) => (id === SELVI ? { id, name: 'Selvi', photoUrl: null, village: 'Melur', phcId: 'f-melur', distanceKm: null } : null),
    ashasNear: async () => [{ id: SELVI, name: 'Selvi', photoUrl: null, village: 'Melur', phcId: 'f-melur', distanceKm: 1.2 }],
    placeNear: async () => ({ village: 'Melur', district: 'Madurai', state: 'TN', distanceKm: 0.4 }),
    contacts: async () => s.contacts,
    addContact: async (_m, c) => { s.contacts.push({ id: `c${s.contacts.length}`, ...c }); return { id: `c${s.contacts.length - 1}` }; },
    markContactNotified: async () => {},
    checkupCount: async () => s.checkups.length,
    addCheckups: async (_m, list) => { s.checkups.push(...list); },
    addAlert: async (a) => { s.alerts.push(a); },
    putFile: async (bucket, path, body) => { s.files.push(`${bucket}/${path}`); s.bodies.push(body as Buffer); },
  };
  return { s, store };
}

const AUTH = { authorization: 'Bearer good-token-0123456789' };
let app: FastifyInstance;
afterEach(async () => { await app?.close(); });

async function make(seed: MotherRow | null, opts: { role?: AuthUser['role']; contacts?: ContactRow[]; sms?: Sms } = {}) {
  const { config } = loadConfig({ NODE_ENV: 'test', JOBS_SECRET: 'jobs-secret-123456' });
  const mem = memoryStore(seed, opts.contacts);
  const sent: string[] = [];
  app = await buildApp(config, [], {
    authenticate: async (req) => {
      if (req.headers.authorization !== AUTH.authorization) throw unauthorized();
      req.user = { id: 'u1', role: opts.role ?? 'mother', lang: 'en', ashaId: null, motherId: null };
    },
    mothers: mem.store,
    sms: opts.sms ?? { send: async (to) => { sent.push(to); return { status: 'sent', sid: 'SM1' }; } },
    events: { record: async () => null },
  });
  const put = (body: object) => app.inject({ method: 'PUT', url: '/onboarding', headers: AUTH, payload: body });
  return { ...mem, sent, put };
}

describe('GET /me', () => {
  it('a new number: Door B, consent first, then the name', async () => {
    await make(null);
    const res = await app.inject({ url: '/me', headers: AUTH });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ role: 'mother', mother: null, onboarding: { door: 'B', consented: false, next: 'name', remaining: 2 } });
  });

  it('the demo mother: Door A with her ASHA and one step left', async () => {
    await make(lakshmi(), { contacts: [{ id: 'c0', name: 'Murugan', relation: 'husband', phone: '+919876543210', priority: 1 }] });
    const me = (await app.inject({ url: '/me', headers: AUTH })).json();
    expect(me.onboarding).toMatchObject({ door: 'A', next: 'doorA', remaining: 1 });
    expect(me.asha).toMatchObject({ name: 'Selvi' });
    expect(me.mother).toMatchObject({ name: 'Lakshmi', village: 'Melur', approx: false });
    expect(me.onboarding.contacts[0].phone).toBe('••••3210'); // never the full number
  });

  it('an ASHA gets no onboarding', async () => {
    await make(null, { role: 'asha' });
    expect((await app.inject({ url: '/me', headers: AUTH })).json()).toMatchObject({ role: 'asha', onboarding: null });
  });
});

describe('PUT /onboarding', () => {
  it('stores nothing before consent', async () => {
    const { s, put } = await make(null);
    const res = await put({ answer: { step: 'name', name: 'Meena' } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('consent_required');
    expect(s.mother).toBeNull();
  });

  it('under 18 needs a guardian', async () => {
    const { put } = await make(null);
    expect((await put({ consent: { version: 'v1', under18: true } })).json().error).toBe('guardian_required');
    const ok = await put({ consent: { version: 'v1', under18: true, guardianRelation: 'mother' } });
    expect(ok.statusCode).toBe(200);
  });

  it('only ASHA-side roles are refused', async () => {
    const { put } = await make(null, { role: 'asha' });
    expect((await put({ consent: { version: 'v1' } })).statusCode).toBe(403);
  });

  it('Door A: one-tap confirm → done and active, no verify alert (card date)', async () => {
    const { s, put } = await make(lakshmi(), { contacts: [{ id: 'c0', name: 'Murugan', relation: 'husband', phone: '+919876543210', priority: 1 }] });
    await put({ lang: 'ta', consent: { version: 'v1' } });
    // Redesign: name + a verified card EDD are already known, so confirming it is her finishes onboarding.
    const me = (await put({ answer: { step: 'doorA', confirmed: true } })).json();
    expect(me.onboarding.next).toBe('done');
    expect(me.mother).toMatchObject({ onboarded: true, status: 'active' });
    expect(s.alerts).toEqual([]); // edd already verified from the card → nothing for the ASHA to verify
  });

  it('Door A "not me" starts fresh and tells her ASHA', async () => {
    const { s, put } = await make(lakshmi());
    await put({ consent: { version: 'v1' } });
    const me = (await put({ answer: { step: 'doorA', confirmed: false } })).json();
    expect(me.onboarding).toMatchObject({ door: 'B', next: 'name' });
    expect(s.mother).toMatchObject({ name: null, edd: null, asha_id: SELVI });
    expect(s.alerts[0]).toMatchObject({ ashaId: SELVI, severity: 'warn', payload: { notMe: true } });
  });

  it('Door B: name + months finishes onboarding and queues the verify alert', async () => {
    const { s, put } = await make(null);
    await put({ lang: 'ta', consent: { version: 'v1' } });
    // Redesign: the self sign-up is just name + when she is due; everything else is a card after Home.
    expect((await put({ answer: { step: 'name', name: '  Meena  ' } })).statusCode).toBe(200);
    const me = (await put({ answer: { step: 'months', months: 5 } })).json();
    expect(s.mother).toMatchObject({ name: 'Meena', edd_source: 'months' });
    expect(me.mother).toMatchObject({ onboarded: true, status: 'active', approx: true });
    expect(me.onboarding.next).toBe('done');
    expect(s.checkups.map((c) => c.kind)).toEqual(['ANC2', 'ANC3', 'ANC4']); // ANC1's window has passed at 5 months
    expect(s.alerts).toEqual([expect.objectContaining({ type: 'unverified', payload: expect.objectContaining({ door: 'B' }) })]);
  });

  it('rejects an ASHA that does not exist', async () => {
    const { put } = await make(null);
    await put({ consent: { version: 'v1' } });
    expect((await put({ answer: { step: 'asha', ashaId: '00000000-0000-4000-8000-000000000999' } })).json().error).toBe('unknown_asha');
  });
});

describe('date ladder on the server', () => {
  const m = blank({ consent_at: '2026-12-10T00:00:00Z', name: 'Meena', onboarding: { door: 'B' } });
  it('months "don\'t know" → last-period month + part → lmp_month', () => {
    let row = { ...m, ...applyAnswer(m, { step: 'months', months: 'unknown' }, '2026-12-10') };
    expect(row.edd).toBeNull();
    row = { ...row, ...applyAnswer(row, { step: 'lmpMonth', month: 7 }, '2026-12-10') };
    expect(row.edd).toBeNull();
    row = { ...row, ...applyAnswer(row, { step: 'lmpPart', part: 'early' }, '2026-12-10') };
    expect(row).toMatchObject({ lmp: '2026-07-05', edd_source: 'lmp_month', edd_verified: false });
  });
  it('no month at all → signs → estimate', () => {
    let row = { ...m, ...applyAnswer(m, { step: 'months', months: 'unknown' }, '2026-12-10') };
    row = { ...row, ...applyAnswer(row, { step: 'lmpMonth', month: 'unknown' }, '2026-12-10') };
    row = { ...row, ...applyAnswer(row, { step: 'moving', value: false }, '2026-12-10') };
    expect(row.edd).toBeNull(); // belly still to ask
    row = { ...row, ...applyAnswer(row, { step: 'belly', value: true }, '2026-12-10') };
    expect(row.edd_source).toBe('estimate');
  });
});

describe('POST /onboarding/contact', () => {
  async function ready(sms?: Sms) {
    const h = await make(blank({ name: 'Meena', lang: 'ta', consent_at: '2026-12-10T00:00:00Z', onboarding: { door: 'B' } }), { sms });
    return h;
  }
  it('adds the contact and sends her the SMS in Tamil', async () => {
    let body = '';
    const { s } = await ready({ send: async (_to, b) => { body = b; return { status: 'sent', sid: 'SM1' }; } });
    const res = await app.inject({ method: 'POST', url: '/onboarding/contact', headers: AUTH, payload: { name: 'Ravi', relation: 'husband', phone: '98765 43210' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().sms).toBe('sent');
    expect(s.contacts[0]).toMatchObject({ phone: '+919876543210', priority: 1 });
    expect(body).toContain('Meena');
    expect(body).toContain('ஜனனி');
  });
  it('trial account: an unverified number is saved but not texted', async () => {
    await ready({ send: async () => ({ status: 'skipped_unverified' }) });
    const res = await app.inject({ method: 'POST', url: '/onboarding/contact', headers: AUTH, payload: { name: 'Ravi', relation: 'husband', phone: '9876543210' } });
    expect(res.json()).toMatchObject({ sms: 'skipped_unverified', me: { onboarding: { contacts: [{ name: 'Ravi' }] } } });
  });
  it('refuses bad and duplicate numbers', async () => {
    await ready();
    const post = (phone: string) => app.inject({ method: 'POST', url: '/onboarding/contact', headers: AUTH, payload: { name: 'R', relation: 'other', phone } });
    expect((await post('12345')).json().error).toBe('invalid_phone');
    expect((await post('9876543210')).statusCode).toBe(200);
    expect((await post('+91 98765 43210')).json().error).toBe('duplicate_contact');
  });
});

describe('POST /onboarding/file', () => {
  it('stores the MCP card photo under her folder in papers, without its GPS metadata', async () => {
    const { s } = await make(blank({ name: 'Meena', consent_at: '2026-12-10T00:00:00Z', onboarding: { door: 'B' } }));
    const res = await app.inject({ method: 'POST', url: '/onboarding/file?kind=card', headers: { ...AUTH, 'content-type': 'image/jpeg' }, payload: jpegWithGps() });
    expect(res.statusCode).toBe(200);
    expect(s.files[0]).toMatch(/^papers\/m-new\/mcp-card-\d+\.jpg$/);
    expect(s.mother!.mcp_photo_url).toMatch(/^m-new\//);
    const stored = s.bodies[0]!;
    expect(stored.includes(Buffer.from('Exif'))).toBe(false);
    expect(stored.includes(Buffer.from('GPS-10.0313'))).toBe(false);
    expect(stored.includes(Buffer.from('JFIF'))).toBe(true);
    expect(stored.subarray(-6).equals(jpegWithGps().subarray(-6))).toBe(true); // image data untouched
  });
  it('refuses a card that is not a real JPEG, and HEIC (its metadata cannot be stripped here)', async () => {
    await make(blank({ consent_at: '2026-12-10T00:00:00Z' }));
    const post = (type: string, payload: Buffer) => app.inject({ method: 'POST', url: '/onboarding/file?kind=card', headers: { ...AUTH, 'content-type': type }, payload });
    expect((await post('image/jpeg', Buffer.alloc(5000, 1))).statusCode).toBe(415);
    expect((await post('image/heic', jpegWithGps())).statusCode).toBe(415);
  });
  it('a landmark must be audio', async () => {
    await make(blank({ consent_at: '2026-12-10T00:00:00Z' }));
    const res = await app.inject({ method: 'POST', url: '/onboarding/file?kind=landmark', headers: { ...AUTH, 'content-type': 'image/jpeg' }, payload: Buffer.alloc(5000, 1) });
    expect(res.statusCode).toBe(415);
  });
});

/** A small but well-formed JPEG: SOI, JFIF (APP0), EXIF with a fake GPS block (APP1), a comment, then image data. */
function jpegWithGps(): Buffer {
  const seg = (marker: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, marker]), Buffer.from([(data.length + 2) >> 8, (data.length + 2) & 0xff]), data]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0GPS-10.0313-78.3388', 'latin1'), Buffer.alloc(1200, 7)])),
    seg(0xfe, Buffer.from('taken at home')),
    seg(0xdb, Buffer.alloc(65, 1)),
    Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0]),
    Buffer.alloc(400, 0x55),
    Buffer.from([0xff, 0xd9]),
  ]);
}
