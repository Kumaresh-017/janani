import { sosSimSms, sosTicks, type SosChannels } from '@janani/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/env.js';
import { unauthorized } from '../src/lib/errors.js';
import { makeLocToken, readLocToken } from '../src/lib/locToken.js';
import { serializeReq } from '../src/lib/logger.js';
import type { SosContext, SosRow, SosStore } from '../src/services/sos.js';
import { callTwiml, twilioSignatureValid } from '../src/services/twilio.js';

const SECRET = 'loc-secret-0123456789abcdef';
const SOS = '11111111-2222-4333-8444-555555555555';
const MOM = { authorization: 'Bearer mother-token-0123456789' };
const ASHA = { authorization: 'Bearer asha-token-0123456789' };
const OTHER_ASHA = { authorization: 'Bearer other-asha-0123456789' };

describe('live-location token', () => {
  it('round-trips, is short, and rejects tampering and expiry', () => {
    const exp = new Date('2026-12-10T12:00:00Z');
    const t = makeLocToken(SECRET, SOS, exp);
    expect(t.length).toBeLessThan(55);
    expect(readLocToken(SECRET, t, new Date('2026-12-10T11:00:00Z'))).toEqual({ ok: true, sosId: SOS, expiresAt: exp });
    expect(readLocToken(SECRET, t, new Date('2026-12-10T12:00:01Z'))).toMatchObject({ ok: false, reason: 'expired', sosId: SOS });
    expect(readLocToken('another-secret-123456789', t, new Date('2026-12-10T11:00:00Z'))).toEqual({ ok: false, reason: 'invalid' });
    const [p, s] = t.split('.');
    expect(readLocToken(SECRET, `${p}.${s!.slice(0, -2)}AA`)).toEqual({ ok: false, reason: 'invalid' });
    expect(readLocToken(SECRET, 'garbage')).toEqual({ ok: false, reason: 'invalid' });
  });
  it('never reaches the request log', () => {
    expect(serializeReq({ method: 'GET', url: `/loc/${makeLocToken(SECRET, SOS, new Date(Date.now() + 60_000))}?l=ta` }).url).toMatch(/^\/loc\/\[token\]/);
  });
});

describe('twilio helpers', () => {
  it('TwiML plays a clip when there is one, else speaks in her language; text is escaped', () => {
    expect(callTwiml({ clipUrl: 'https://x/a.mp3', text: 'x', lang: 'ta' })).toContain('<Play>https://x/a.mp3</Play>');
    const say = callTwiml({ text: 'Lakshmi <b> & co', lang: 'ta' });
    expect(say).toContain('language="ta-IN"');
    expect(say).toContain('Lakshmi &lt;b&gt; &amp; co');
    expect(callTwiml({ text: 'x', lang: 'as' })).toContain('language="en-IN"');
  });
  it('checks the webhook signature (Twilio\'s documented example)', () => {
    // https://www.twilio.com/docs/usage/webhooks/webhooks-security
    const params = { CallSid: 'CA1234567890ABCDE', Caller: '+12349013030', Digits: '1234', From: '+12349013030', To: '+18005551212' };
    const url = 'https://mycompany.com/myapp.php?foo=1&bar=2';
    expect(twilioSignatureValid('12345', url, params, '0/KCTR6DLpKmkAf8muzZqo1nDgQ=')).toBe(true);
    expect(twilioSignatureValid('12345', url, { ...params, Digits: '9' }, '0/KCTR6DLpKmkAf8muzZqo1nDgQ=')).toBe(false);
    expect(twilioSignatureValid('12345', url, params, undefined)).toBe(false);
  });
});

describe('shared SOS helpers', () => {
  it('ticks: ASHA told, family told, ASHA coming', () => {
    const ch: SosChannels = {
      'push.asha': { status: 'no_device', at: '', to: 'asha' },
      'sms.asha': { status: 'skipped_unverified', at: '', to: 'asha' },
      'call.asha': { status: 'queued', at: '', to: 'asha' },
      'sms.contact.1': { status: 'failed', at: '', to: 'contact' },
    };
    expect(sosTicks(ch, 'active')).toEqual({ ashaTold: true, familyTold: false, ashaComing: false });
    expect(sosTicks({ sim_sms: { status: 'sent', at: '', to: 'mother' } }, 'acked')).toEqual({ ashaTold: false, familyTold: true, ashaComing: true });
  });
  it('offline SIM SMS reads in her voice with a plain map link', () => {
    const t = sosSimSms('ta', 'Lakshmi', 'ரத்தம் போகுது', { lat: 10.031234, lng: 78.338811 });
    expect(t).toContain('https://maps.google.com/?q=10.03123,78.33881');
    expect(t).toContain('Lakshmi');
    expect(sosSimSms('en', 'Lakshmi', 'Bleeding', null)).not.toContain('maps');
  });
});

// ── Routes with an in-memory store ──────────────────────────────────────────

type Sent = { to: string; body?: string; twiml?: string; status?: string };

function memoryStore(ctx: SosContext) {
  const rows = new Map<string, SosRow>();
  const pings: { id: string; lat: number; lng: number }[] = [];
  const alerts: { sosId: string; ack?: string; resolved?: boolean }[] = [];
  const store: SosStore = {
    context: async (id) => (id === ctx.mother.id ? ctx : null),
    get: async (id) => rows.get(id) ?? null,
    open: async (m) => [...rows.values()].find((r) => r.mother_id === m && r.status !== 'resolved') ?? null,
    insert: async (row) => {
      const had = rows.get(row.id);
      if (had) return { row: had, created: false };
      const r: SosRow = { acked_at: null, acked_by: null, outcome: null, resolved_at: null, created_at: '2026-12-10T10:00:00Z', ...row };
      rows.set(r.id, r);
      return { row: r, created: true };
    },
    update: async (id, patch, ifStep) => {
      const r = rows.get(id);
      if (!r || (ifStep !== undefined && r.escalation_step !== ifStep)) return null;
      Object.assign(r, patch);
      return r;
    },
    addChannels: async (id, add) => { const r = rows.get(id); if (r) r.channels = { ...r.channels, ...add }; },
    addPing: async (id, p) => { pings.push({ id, lat: p.lat, lng: p.lng }); },
    latestPing: async (id) => { const p = pings.filter((x) => x.id === id).pop(); return p ? { lat: p.lat, lng: p.lng, accuracy: 12, at: '2026-12-10T10:01:00Z' } : null; },
    pushTokens: async (u) => (u === 'asha-user' ? ['ExponentPushToken[abc]'] : []),
    addAlert: async (a) => { alerts.push({ sosId: a.sosId }); },
    ackAlert: async (id, by) => { for (const a of alerts) if (a.sosId === id) a.ack = by; },
    resolveAlerts: async (id) => { for (const a of alerts) if (a.sosId === id) a.resolved = true; },
    due: async (now) => [...rows.values()].filter((r) => r.status === 'active' && r.next_escalation_at && Date.parse(r.next_escalation_at) <= now.getTime()),
    callClip: async () => null,
  };
  return { store, rows, pings, alerts };
}

let app: FastifyInstance;
afterEach(async () => { await app?.close(); });

async function make(opts: { demo?: boolean } = {}) {
  const { config } = loadConfig({
    NODE_ENV: 'test', JOBS_SECRET: 'jobs-secret-123456', LOC_TOKEN_SECRET: SECRET, SOS_ESCALATION_SECONDS: '60',
    PUBLIC_API_BASE_URL: 'https://api.example', DEMO_MODE: opts.demo === false ? 'false' : 'true', DEMO_EMERGENCY_NUMBER: '+910000000999',
  });
  const ctx: SosContext = {
    mother: { id: 'm1', userId: 'u1', name: 'Lakshmi', lang: 'ta', state: 'TN', village: 'Melur', lat: 10.03, lng: 78.33 },
    asha: { id: 'a1', name: 'Selvi', phone: '+910000000002', lang: 'ta', userId: 'asha-user' },
    contacts: [{ name: 'Murugan', phone: '+910000000901', priority: 1 }, { name: 'Amma', phone: '+910000000902', priority: 2 }],
    phc: { name: 'Melur PHC', phone: '04522415000' },
  };
  const m = memoryStore(ctx);
  const sms: Sent[] = [];
  const calls: Sent[] = [];
  const pushes: string[][] = [];
  const events: { kind: string; status?: string }[] = [];
  app = await buildApp(config, [], {
    authenticate: async (req) => {
      const h = req.headers.authorization;
      if (h === MOM.authorization) req.user = { id: 'u1', role: 'mother', lang: 'ta', ashaId: null, motherId: 'm1' };
      else if (h === ASHA.authorization) req.user = { id: 'asha-user', role: 'asha', lang: 'ta', ashaId: 'a1', motherId: null };
      else if (h === OTHER_ASHA.authorization) req.user = { id: 'x', role: 'asha', lang: 'hi', ashaId: 'a9', motherId: null };
      else throw unauthorized();
    },
    sosStore: m.store,
    sms: { send: async (to, body) => { sms.push({ to, body }); return to.endsWith('902') ? { status: 'skipped_unverified' } : { status: 'sent', sid: `SM${sms.length}` }; } },
    calls: { call: async (to, twiml, status) => { calls.push({ to, twiml, status }); return { status: 'queued', sid: `CA${calls.length}` }; } },
    push: { send: async (msg) => { pushes.push(msg.to); return { status: 'sent', ids: ['t1'], failed: 0 }; } },
    events: { record: async (e) => { events.push({ kind: e.kind, status: e.status }); return null; } },
  });
  return { ...m, sms, calls, pushes, events, config };
}

const start = (body: Record<string, unknown> = {}) =>
  app.inject({ method: 'POST', url: '/sos', headers: MOM, payload: { id: SOS, category: 'bleeding', lat: 10.0312, lng: 78.3388, accuracy: 15, ...body } });

describe('POST /sos', () => {
  it('fans out to her ASHA (push, SMS, call) and family (SMS); ticks follow', async () => {
    const t = await make();
    const res = await start();
    expect(res.statusCode).toBe(200);
    const v = res.json();
    expect(v).toMatchObject({ id: SOS, status: 'active', category: 'bleeding', created: true, asha: { name: 'Selvi' }, ticks: { ashaTold: true, familyTold: true, ashaComing: false } });
    expect(Object.keys(v.channels).sort()).toEqual(['call.asha', 'push.asha', 'sms.asha', 'sms.contact.1', 'sms.contact.2']);
    expect(v.channels['sms.contact.2'].status).toBe('skipped_unverified');
    expect(t.pushes).toEqual([['ExponentPushToken[abc]']]);
    const ashaSms = t.sms.find((s) => s.to === '+910000000002')!.body!;
    expect(ashaSms).toContain('Lakshmi');
    expect(ashaSms).toContain('ரத்தம்');
    expect(ashaSms).toMatch(/https:\/\/api\.example\/loc\/[\w-]+\.[\w-]+\?l=ta/);
    expect(t.calls[0]!.twiml).toContain('Lakshmi');
    expect(t.calls[0]!.status).toBe(`https://api.example/twilio/status?sos=${SOS}&key=call.asha`);
    expect(t.events.map((e) => e.kind)).toEqual(expect.arrayContaining(['sos.started', 'push.sent', 'sms.sent', 'call.sent', 'twilio.skipped_unverified']));
    expect(t.alerts).toHaveLength(1);
  });

  it('is idempotent on the phone\'s id (outbox replay sends nothing twice)', async () => {
    const t = await make();
    await start();
    const again = await start({ startedOffline: true });
    expect(again.json()).toMatchObject({ id: SOS, created: false });
    expect(t.sms).toHaveLength(3);
    expect(t.calls).toHaveLength(1);
  });

  it('records the SIM SMS she sent while offline', async () => {
    await make();
    const v = (await start({ startedOffline: true, simSmsSent: 2 })).json();
    expect(v.channels.sim_sms).toMatchObject({ status: 'sent', to: 'mother' });
  });

  it('only mothers start one; bad input is refused', async () => {
    await make();
    expect((await app.inject({ method: 'POST', url: '/sos', headers: ASHA, payload: { id: SOS, category: 'bleeding' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/sos', headers: MOM, payload: { id: 'nope', category: 'bleeding' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/sos', headers: MOM, payload: { id: SOS, category: 'hunger' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/sos', payload: { id: SOS, category: 'bleeding' } })).statusCode).toBe(401);
  });
});

describe('after the start', () => {
  it('her ASHA sees it and says "I\'m going"; another ASHA cannot', async () => {
    const t = await make();
    await start();
    expect((await app.inject({ method: 'GET', url: `/sos/${SOS}`, headers: OTHER_ASHA })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/sos/${SOS}/ack`, headers: MOM })).statusCode).toBe(403);
    const acked = (await app.inject({ method: 'POST', url: `/sos/${SOS}/ack`, headers: ASHA })).json();
    expect(acked).toMatchObject({ status: 'acked', ticks: { ashaComing: true } });
    expect(t.alerts[0]!.ack).toBe('asha-user');
    expect((await app.inject({ method: 'GET', url: '/sos/open', headers: MOM })).json().sos).toMatchObject({ id: SOS, status: 'acked' });
  });

  it('location pings update the live page', async () => {
    const t = await make();
    await start();
    const r = await app.inject({ method: 'POST', url: `/sos/${SOS}/location`, headers: MOM, payload: { lat: 10.04, lng: 78.34, accuracy: 9 } });
    expect(r.json()).toEqual({ ok: true });
    expect(t.rows.get(SOS)).toMatchObject({ lat: 10.04, lng: 78.34 });
    const link = t.sms[0]!.body!.match(/\/loc\/([\w-]+\.[\w-]+)\?l=ta/)![1]!;
    const page = await app.inject({ method: 'GET', url: `/loc/${link}?l=ta` });
    expect(page.statusCode).toBe(200);
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.headers['referrer-policy']).toBe('strict-origin');
    expect(page.body).toContain('Lakshmi');
    expect(page.body).toContain('tel:+910000000999'); // demo mode never links the real 108
    expect(page.body).not.toContain('tel:108');
    const data = (await app.inject({ method: 'GET', url: `/loc/${link}/data?l=en` })).json();
    expect(data).toMatchObject({ state: 'live', name: 'Lakshmi', sign: 'Bleeding', lat: 10.04, lng: 78.34, approx: false });
  });

  it('"It was a mistake" tells everyone who got an SMS, and the link dies', async () => {
    const t = await make();
    await start();
    const link = t.sms[0]!.body!.match(/\/loc\/([\w-]+\.[\w-]+)\?/)![1]!;
    const before = t.sms.length;
    const v = (await app.inject({ method: 'POST', url: `/sos/${SOS}/resolve`, headers: MOM, payload: { outcome: 'false_alarm' } })).json();
    expect(v).toMatchObject({ status: 'resolved', outcome: 'false_alarm' });
    const ok = t.sms.slice(before);
    expect(ok.map((s) => s.to).sort()).toEqual(['+910000000002', '+910000000901']); // the skipped number got nothing before, so nothing now
    expect(ok[0]!.body).toContain('Lakshmi');
    expect(t.alerts[0]!.resolved).toBe(true);
    expect((await app.inject({ method: 'GET', url: `/loc/${link}/data` })).json()).toEqual({ state: 'resolved' });
    // She may not pick ASHA-only outcomes.
    expect((await app.inject({ method: 'POST', url: `/sos/${SOS}/resolve`, headers: MOM, payload: { outcome: 'referred' } })).statusCode).toBe(400);
  });
});

describe('escalation (/jobs/sweep)', () => {
  const sweep = () => app.inject({ method: 'POST', url: '/jobs/sweep', headers: { 'x-jobs-secret': 'jobs-secret-123456' } });

  it('nobody acknowledged: ASHA again, then family, then the PHC (demo phone), one step per due time', async () => {
    const t = await make();
    await start();
    const due = () => { t.rows.get(SOS)!.next_escalation_at = '2000-01-01T00:00:00Z'; };
    expect((await sweep()).json().ran).toEqual(['sos:0']); // not due yet
    due(); await sweep();
    expect(t.calls.map((c) => c.to)).toEqual(['+910000000002', '+910000000002']);
    due(); await sweep();
    expect(t.calls.at(-1)!.to).toBe('+910000000901');
    expect(t.calls.at(-1)!.twiml).toContain('108');
    due(); await sweep();
    expect(t.calls.at(-1)!.to).toBe('+910000000999');
    expect(t.rows.get(SOS)).toMatchObject({ escalation_step: 3, next_escalation_at: null });
    expect(Object.keys(t.rows.get(SOS)!.channels)).toEqual(expect.arrayContaining(['call.asha.2', 'call.contact.1', 'sms.phc', 'call.phc']));
    expect(t.events.filter((e) => e.kind === 'sos.escalated')).toHaveLength(3);
  });

  it('stops once her ASHA acknowledges', async () => {
    const t = await make();
    await start();
    await app.inject({ method: 'POST', url: `/sos/${SOS}/ack`, headers: ASHA });
    t.rows.get(SOS)!.next_escalation_at = '2000-01-01T00:00:00Z';
    await sweep();
    expect(t.calls).toHaveLength(1);
  });

  it('outside demo mode the PHC\'s own number is called', async () => {
    const t = await make({ demo: false });
    await start();
    for (let i = 0; i < 3; i++) { t.rows.get(SOS)!.next_escalation_at = '2000-01-01T00:00:00Z'; await sweep(); }
    expect(t.calls.at(-1)!.to).toBe('04522415000');
  });
});

describe('/loc and /twilio guards', () => {
  it('unknown or forged links show the expired page', async () => {
    await make();
    const r = await app.inject({ method: 'GET', url: '/loc/abc.def' });
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('expired');
    expect(r.body).not.toContain('leaflet');
  });
  it('a Twilio callback without a valid signature is refused', async () => {
    await make();
    const r = await app.inject({
      method: 'POST', url: `/twilio/status?sos=${SOS}&key=call.asha`,
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': 'bad' }, payload: 'CallStatus=completed',
    });
    expect(r.statusCode).toBe(403);
  });
});
