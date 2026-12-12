import { homeView, type HomeBundle } from '@janani/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/env.js';
import { unauthorized } from '../src/lib/errors.js';
import { reportTarget, toBundle, type HomeRaw, type HomeStore } from '../src/services/home.js';
import type { MotherRow, MotherStore } from '../src/services/mothers.js';

const AUTH = { authorization: 'Bearer good-token-0123456789' };
const C3 = '00000000-0000-4000-8000-0000000000c3';
const C1 = '00000000-0000-4000-8000-0000000000c1';

function raw(): HomeRaw {
  return {
    mother: {
      id: 'm1', name: 'Lakshmi', village: 'Melur', district: 'Madurai', state: 'TN', lang: 'ta', lat: 10.03, lng: 78.33,
      edd: '2027-03-11', edd_source: 'card', edd_verified: true, shared_phone: false, rch_status: 'registered', delivered_at: null,
      age: 24, gravida: 2, live_children: 1, facts: { bpl: true, welfareCategory: true, notAFact: 'x', state: 'TN' },
      mcp_photo_url: 'm1/card.jpg', updated_at: '2026-12-01T00:00:00Z', asha_id: 'a1',
    },
    asha: { id: 'a1', name: 'Selvi', phone: '+919999900002', photo_url: null, phc_id: 'f1' },
    facilities: [
      { id: 'f1', name: 'Melur PHC', phone: '04522415000', pmsma: true, state: 'TN', lat: 10.03, lng: 78.34 },
      { id: 'f2', name: 'Madurai GH', phone: null, pmsma: true, state: 'TN', lat: 9.93, lng: 78.12 },
    ],
    checkups: [
      { id: C1, kind: 'ANC1', due_date: '2026-08-13', done_at: '2026-08-13T05:30:00Z', facility_id: 'f1', photo_urls: ['m1/r1.jpg'], updated_at: '2026-08-13T06:00:00Z' },
      { id: C3, kind: 'ANC3', due_date: '2026-12-12', done_at: null, facility_id: 'f1', photo_urls: [], updated_at: null },
    ],
    plan: [{ item: 'transport', status: 'confirmed', value: '108' }],
    schemes: [{ scheme_id: 'tn_mrmbs', status: 'applied' }],
    contacts: [{ name: 'Amma', relation: 'mother', phone: '+910000000902', priority: 2 }, { name: 'Murugan', relation: 'husband', phone: '+910000000901', priority: 1 }],
    insurance: [{ scheme: 'PMJAY', photo_url: null, created_at: '2026-11-01T00:00:00Z' }],
    numbers: null,
  };
}

describe('toBundle (rows → GET /home)', () => {
  const b = toBundle(raw(), new Date('2026-12-10T04:00:00Z'));
  it('keeps only engine facts and adds what the record knows', () => {
    expect(b.mother.facts).toEqual({ bpl: true, welfareCategory: true, state: 'TN', age: 24, gravida: 2, liveChildren: 1, pmjayCard: true });
  });
  it('her health centre is her ASHA\'s PHC; check-ups carry its name', () => {
    expect(b.facility).toEqual({ name: 'Melur PHC', phone: '04522415000', pmsma: true });
    expect(b.checkups[1]).toMatchObject({ kind: 'ANC3', facilityName: 'Melur PHC', doneAt: null });
    expect(b.checkups[0]!.doneAt).toBe('2026-08-13');
  });
  it('all 5 plan items, contacts by priority, default emergency numbers', () => {
    expect(Object.keys(b.plan)).toEqual(['transport', 'companion', 'money', 'hospital', 'bloodDonor']);
    expect(b.plan.companion).toEqual({ status: 'missing', value: null });
    expect(b.contacts.map((c) => c.name)).toEqual(['Murugan', 'Amma']);
    expect(b.numbers.ambulance).toBe('108');
  });
  it('papers: card and report, newest first', () => {
    expect(b.papers.map((p) => p.kind)).toEqual(['card', 'report']);
  });
  it('the phone can build Home from it', () => {
    const v = homeView(b, '2026-12-10');
    expect(v.next).toMatchObject({ kind: 'checkup', inDays: 2 });
    expect(v.money.find((m) => m.scheme.id === 'tn_mrmbs')?.status).toBe('applied');
  });
  it('a report goes to the latest done check-up, else the next one', () => {
    expect(reportTarget(raw().checkups)).toBe(C1);
    expect(reportTarget(raw().checkups.slice(1))).toBe(C3);
    expect(reportTarget([])).toBeNull();
  });
});

let app: FastifyInstance;
afterEach(async () => { await app?.close(); });

const mother = { id: 'm1', user_id: 'u1', consent_at: '2026-12-01T00:00:00Z', lang: 'ta' } as MotherRow;

async function make(role: 'mother' | 'asha' = 'mother') {
  const { config } = loadConfig({ NODE_ENV: 'test', JOBS_SECRET: 'jobs-secret-123456' });
  const r = raw();
  const files: { path: string; bytes: Buffer }[] = [];
  const events: string[] = [];
  const home: HomeStore = {
    raw: async (id) => (id === 'm1' ? r : null),
    checkupDone: async (_m, id) => {
      const c = r.checkups.find((x) => x.id === id);
      if (!c) return false;
      c.done_at ??= '2026-12-10T05:00:00Z';
      return true;
    },
    setPlan: async (_m, item, status, value) => { r.plan = [...r.plan.filter((p) => p.item !== item), { item, status, value }]; },
    addReport: async (_m, id, path) => {
      const c = r.checkups.find((x) => x.id === id);
      if (!c) return false;
      c.photo_urls = [...(c.photo_urls ?? []), path];
      return true;
    },
    addInsurancePhoto: async (_m, path) => { r.insurance[0]!.photo_url = path; },
    hasPaper: async (_m, ref) =>
      r.mother.mcp_photo_url === ref ||
      r.checkups.some((c) => (c.photo_urls ?? []).includes(ref)) ||
      r.insurance.some((i) => i.photo_url === ref),
    signedUrl: async (path) => `https://storage.example/${path}?token=t`,
  };
  const mothers = {
    byUser: async (u: string) => (u === 'u1' ? mother : null),
    putFile: async (_b: string, path: string, bytes: Buffer) => { files.push({ path, bytes }); },
    update: async (_id: string, patch: Partial<MotherRow>) => { if (patch.mcp_photo_url) r.mother.mcp_photo_url = patch.mcp_photo_url; return mother; },
  } as unknown as MotherStore;
  app = await buildApp(config, [], {
    authenticate: async (req) => {
      if (req.headers.authorization !== AUTH.authorization) throw unauthorized();
      req.user = { id: 'u1', role, lang: 'ta', ashaId: null, motherId: 'm1' };
    },
    mothers,
    home,
    events: { record: async (e) => { events.push(e.kind); return null; } },
  });
  return { r, files, events };
}

function jpegWithGps(): Buffer {
  const seg = (marker: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, marker]), Buffer.from([(data.length + 2) >> 8, (data.length + 2) & 0xff]), data]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0GPS-10.0313-78.3388', 'latin1'), Buffer.alloc(1200, 7)])),
    seg(0xdb, Buffer.alloc(65, 1)),
    Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0]),
    Buffer.alloc(400, 0x55),
    Buffer.from([0xff, 0xd9]),
  ]);
}

describe('Home routes', () => {
  it('GET /home needs a login and a mother', async () => {
    await make();
    expect((await app.inject({ url: '/home' })).statusCode).toBe(401);
    const res = await app.inject({ url: '/home', headers: AUTH });
    expect(res.statusCode).toBe(200);
    const b = res.json() as HomeBundle;
    expect(b).toMatchObject({ v: 1, mother: { name: 'Lakshmi' }, asha: { name: 'Selvi' } });
    await app.close();
    await make('asha');
    expect((await app.inject({ url: '/home', headers: AUTH })).statusCode).toBe(403);
  });

  it('marks her check-up done and logs it; someone else\'s check-up is a 404', async () => {
    const { events } = await make();
    const res = await app.inject({ method: 'POST', url: `/checkups/${C3}/done`, headers: AUTH });
    expect(res.statusCode).toBe(200);
    expect((res.json() as HomeBundle).checkups.find((c) => c.id === C3)?.doneAt).toBe('2026-12-10');
    expect(events).toContain('checkup.done');
    const other = await app.inject({ method: 'POST', url: '/checkups/00000000-0000-4000-8000-000000000999/done', headers: AUTH });
    expect(other.statusCode).toBe(404);
  });

  it('updates a birth-plan item', async () => {
    await make();
    const res = await app.inject({ method: 'PUT', url: '/plan/companion', headers: AUTH, payload: { status: 'confirmed', value: 'Amma' } });
    expect(res.statusCode).toBe(200);
    expect((res.json() as HomeBundle).plan.companion).toEqual({ status: 'confirmed', value: 'Amma' });
    expect((await app.inject({ method: 'PUT', url: '/plan/car', headers: AUTH, payload: { status: 'confirmed', value: null } })).statusCode).toBe(400);
  });

  it('stores a report photo without its GPS metadata, on her latest check-up', async () => {
    const { files, r } = await make();
    const res = await app.inject({ method: 'POST', url: '/papers?kind=report', headers: { ...AUTH, 'content-type': 'image/jpeg' }, payload: jpegWithGps() });
    expect(res.statusCode).toBe(200);
    expect(files).toHaveLength(1);
    expect(files[0]!.path).toMatch(/^m1\/report-\d+\.jpg$/);
    expect(files[0]!.bytes.includes(Buffer.from('GPS-10.0313'))).toBe(false);
    expect(r.checkups[0]!.photo_urls).toContain(files[0]!.path);
    const bad = await app.inject({ method: 'POST', url: '/papers?kind=report', headers: { ...AUTH, 'content-type': 'image/png' }, payload: Buffer.alloc(2000, 1) });
    expect(bad.statusCode).toBe(415);
  });

  it('gives a short-lived link only for her own papers', async () => {
    await make();
    const ok = await app.inject({ url: '/papers/url?ref=m1%2Fcard.jpg', headers: AUTH });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().url).toContain('m1/card.jpg');
    expect((await app.inject({ url: '/papers/url?ref=m2%2Fcard.jpg', headers: AUTH })).statusCode).toBe(404);
  });
});
