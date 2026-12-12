import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type Deps } from '../src/app.js';
import { loadConfig } from '../src/env.js';
import type { AuthUser } from '../src/lib/auth.js';
import { HttpError, unauthorized } from '../src/lib/errors.js';
import { makeEventLog } from '../src/services/eventLog.js';

const mother: AuthUser = { id: 'u1', role: 'mother', lang: 'ta', ashaId: null, motherId: 'm1' };
const AUTH = { authorization: 'Bearer good-token-0123456789' };

let app: FastifyInstance;
afterEach(async () => { await app?.close(); });

async function make(extra: Record<string, string> = {}, deps: Partial<Deps> = {}) {
  const { config } = loadConfig({ NODE_ENV: 'test', JOBS_SECRET: 'jobs-secret-123456', ...extra });
  const calls: string[] = [];
  app = await buildApp(config, [], {
    authenticate: async (req) => {
      if (req.headers.authorization !== AUTH.authorization) throw unauthorized();
      req.user = mother;
    },
    sarvam: {
      models: { stt: 'saaras:v3', tts: 'bulbul:v4-flash', speaker: 'roopa_hi_companion', translate: 'sarvam-translate:v1' },
      speakerFor: (lang) => (lang === 'en' ? 'roopa_en_conversational' : 'roopa_hi_companion'),
      stt: async (_a, mime, lang) => { calls.push(`stt:${mime}:${lang}`); return { text: 'எனக்கு இரத்தப்போக்கு', lang: lang === 'auto' ? 'ta' : lang }; },
      tts: async () => new Uint8Array([1]),
      translate: async (t, f, to) => { calls.push(`tr:${f}>${to}`); return `[${to}] ${t}`; },
    },
    tts: async (k) => { calls.push(`tts:${k.lang}:${k.speaker}`); return { url: 'https://storage.test/x.mp3', cached: false, path: 'x' }; },
    ...deps,
  });
  return calls;
}

const clip = (n = 4000) => Buffer.alloc(n, 1);

describe('POST /stt', () => {
  it('needs a login', async () => {
    await make();
    const res = await app.inject({ method: 'POST', url: '/stt?lang=ta', headers: { 'content-type': 'audio/mp4' }, payload: clip() });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'unauthorized', reqId: expect.any(String) });
  });
  it('transcribes and runs the danger rules on what was heard', async () => {
    const calls = await make();
    const res = await app.inject({ method: 'POST', url: '/stt?lang=ta', headers: { ...AUTH, 'content-type': 'audio/mp4' }, payload: clip() });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ text: 'எனக்கு இரத்தப்போக்கு', lang: 'ta', safety: { kind: 'danger', category: 'bleeding' } });
    expect(calls).toContain('stt:audio/mp4:ta');
  });
  it('defaults to auto-detect and accepts octet-stream as m4a', async () => {
    const calls = await make();
    const res = await app.inject({ method: 'POST', url: '/stt', headers: { ...AUTH, 'content-type': 'application/octet-stream' }, payload: clip() });
    expect(res.statusCode).toBe(200);
    expect(calls).toContain('stt:audio/mp4:auto');
  });
  it('rejects empty clips, JSON bodies and unknown languages', async () => {
    await make();
    expect((await app.inject({ method: 'POST', url: '/stt?lang=ta', headers: { ...AUTH, 'content-type': 'audio/mp4' }, payload: clip(100) })).json().error).toBe('audio_too_short');
    expect((await app.inject({ method: 'POST', url: '/stt?lang=ta', headers: AUTH, payload: { a: 1 } })).statusCode).toBe(415);
    expect((await app.inject({ method: 'POST', url: '/stt?lang=xx', headers: { ...AUTH, 'content-type': 'audio/mp4' }, payload: clip() })).json().error).toBe('invalid_request');
  });
  it('refuses clips over 5 MB', async () => {
    await make();
    const res = await app.inject({ method: 'POST', url: '/stt?lang=ta', headers: { ...AUTH, 'content-type': 'audio/mp4' }, payload: clip(5 * 1024 * 1024 + 1) });
    expect(res.statusCode).toBe(413);
  });
});

describe('POST /tts', () => {
  it('returns a signed URL for a Bulbul language', async () => {
    const calls = await make();
    const res = await app.inject({ method: 'POST', url: '/tts', headers: AUTH, payload: { text: 'வணக்கம்', lang: 'ta' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ url: 'https://storage.test/x.mp3', cached: false, expiresInSec: 86400 });
    expect(calls).toContain('tts:ta:roopa_hi_companion');
    await app.inject({ method: 'POST', url: '/tts', headers: AUTH, payload: { text: 'Hello', lang: 'en' } });
    expect(calls).toContain('tts:en:roopa_en_conversational');
  });
  it('tells the app to use the phone voice where Sarvam has none', async () => {
    await make();
    const res = await app.inject({ method: 'POST', url: '/tts', headers: AUTH, payload: { text: 'নমস্কাৰ', lang: 'as' } });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: 'no_voice', fallback: 'device' });
  });
  it('validates text length', async () => {
    await make();
    const res = await app.inject({ method: 'POST', url: '/tts', headers: AUTH, payload: { text: 'x'.repeat(2501), lang: 'ta' } });
    expect(res.statusCode).toBe(400);
  });
  it('passes upstream errors through with a clear code', async () => {
    await make({}, { tts: async () => { throw new HttpError(503, 'upstream_busy', 'busy', { retryAfterSec: 5 }); } });
    const res = await app.inject({ method: 'POST', url: '/tts', headers: AUTH, payload: { text: 'hi', lang: 'hi' } });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ error: 'upstream_busy', retryAfterSec: 5 });
  });
  it('hides unexpected errors behind "internal"', async () => {
    await make({}, { tts: async () => { throw new Error('secret detail'); } });
    const res = await app.inject({ method: 'POST', url: '/tts', headers: AUTH, payload: { text: 'hi', lang: 'hi' } });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('secret detail');
  });
});

describe('POST /translate', () => {
  it('translates between two languages', async () => {
    const calls = await make();
    const res = await app.inject({ method: 'POST', url: '/translate', headers: AUTH, payload: { text: 'வணக்கம்', from: 'ta', to: 'hi' } });
    expect(res.json()).toEqual({ text: '[hi] வணக்கம்', from: 'ta', to: 'hi' });
    expect(calls).toContain('tr:ta>hi');
  });
  it('rejects bad input', async () => {
    await make();
    const res = await app.inject({ method: 'POST', url: '/translate', headers: AUTH, payload: { text: '', from: 'ta', to: 'zz' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().issues.length).toBeGreaterThan(0);
  });
});

describe('rate limiting', () => {
  it('limits one login to 60 translations a minute', async () => {
    await make();
    const send = () => app.inject({ method: 'POST', url: '/translate', headers: AUTH, payload: { text: 'a', from: 'en', to: 'hi' } });
    for (let i = 0; i < 60; i++) expect((await send()).statusCode).toBe(200);
    const res = await send();
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toBe('rate_limited');
  });
});

describe('POST /jobs/sweep', () => {
  it('needs the jobs secret', async () => {
    await make();
    expect((await app.inject({ method: 'POST', url: '/jobs/sweep' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/jobs/sweep', headers: { 'x-jobs-secret': 'jobs-secret-12345X' } })).statusCode).toBe(401);
    const ok = await app.inject({ method: 'POST', url: '/jobs/sweep', headers: { 'x-jobs-secret': 'jobs-secret-123456' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ ok: true, ran: [] });
  });
});

describe('unknown routes', () => {
  it('answer 404 with a request id', async () => {
    await make();
    const res = await app.inject({ method: 'GET', url: '/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: 'not_found', reqId: expect.any(String) });
  });
});

describe('event log', () => {
  it('masks phones, scrubs secrets and never throws', async () => {
    const lines: unknown[] = [];
    const log = { info: (o: unknown) => lines.push(o), warn: (o: unknown) => lines.push(o) } as never;
    const inserted: unknown[] = [];
    const db = {
      from: () => ({
        insert: (row: unknown) => { inserted.push(row); return { select: () => ({ single: async () => ({ data: { id: 7 }, error: null }) }) }; },
      }),
    } as never;
    const events = makeEventLog(db, log, ['sk-ant-supersecret']);
    const id = await events.record({ kind: 'sms.sent', channel: 'sms', status: 'ok', detail: { to: '+919876543210', note: 'key sk-ant-supersecret' } });
    expect(id).toBe(7);
    expect(inserted[0]).toMatchObject({ kind: 'sms.sent', channel: 'sms', detail: { to: '••••3210', note: 'key [secret]' } });

    const broken = { from: () => ({ insert: () => ({ select: () => ({ single: async () => ({ data: null, error: new Error('db down') }) }) }) }) } as never;
    expect(await makeEventLog(broken, log).record({ kind: 'x' })).toBeNull();
    expect(await makeEventLog(null, log).record({ kind: 'x' })).toBeNull();
  });
});
