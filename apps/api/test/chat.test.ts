import type { SupabaseClient } from '@supabase/supabase-js';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/env.js';
import type { AuthUser } from '../src/lib/auth.js';
import { unauthorized } from '../src/lib/errors.js';

const MOTHER_ID = '11111111-1111-4111-8111-111111111111';
const ASHA_ID = '22222222-2222-4222-8222-222222222222';

const motherUser: AuthUser = { id: 'u-mother', role: 'mother', lang: 'hi', ashaId: null, motherId: MOTHER_ID };
const ashaUser: AuthUser = { id: 'u-asha', role: 'asha', lang: 'kn', ashaId: ASHA_ID, motherId: null };

type MsgRow = {
  id: string;
  mother_id: string;
  sender_id: string;
  sender_role: 'mother' | 'asha' | 'system';
  orig_lang: string;
  orig_text: string;
  translations: Record<string, string>;
  urgent: boolean;
  read_at: string | null;
  created_at: string;
};

function makeFakeDb() {
  const state = {
    profiles: { 'u-mother': { id: 'u-mother', lang: 'hi' }, 'u-asha': { id: 'u-asha', lang: 'kn' } } as Record<string, { id: string; lang: string }>,
    ashas: { [ASHA_ID]: { id: ASHA_ID, name: 'Kavitha', lang: 'kn', phone: '+919000000002', user_id: 'u-asha' } } as Record<string, { id: string; name: string; lang: string; phone: string; user_id: string }>,
    mothers: { [MOTHER_ID]: { id: MOTHER_ID, name: 'Priya', lang: 'hi', phone: '+919000000001', asha_id: ASHA_ID, user_id: 'u-mother' } } as Record<string, { id: string; name: string; lang: string; phone: string; asha_id: string; user_id: string }>,
    messages: [] as MsgRow[],
  };

  let seq = 1;
  const from = (table: string) => {
    let op: 'select' | 'update' | 'insert' = 'select';
    let patch: Record<string, unknown> = {};
    let inserted: Record<string, unknown> | null = null;
    const eqs: [string, unknown][] = [];
    let inFilter: [string, unknown[]] | null = null;

    const run = async (singleMode?: 'single' | 'maybeSingle') => {
      if (table === 'profiles') {
        if (op === 'update') {
          const id = eqs.find(([k]) => k === 'id')?.[1] as string;
          if (state.profiles[id]) Object.assign(state.profiles[id], patch);
          return { data: state.profiles[id] ?? null, error: null };
        }
      }
      if (table === 'ashas') {
        if (op === 'update') {
          const id = eqs.find(([k]) => k === 'id')?.[1] as string;
          if (state.ashas[id]) Object.assign(state.ashas[id], patch);
          return { data: state.ashas[id] ?? null, error: null };
        }
      }
      if (table === 'mothers') {
        const id = eqs.find(([k]) => k === 'id')?.[1] as string;
        if (op === 'update') {
          if (state.mothers[id]) Object.assign(state.mothers[id], patch);
          return { data: state.mothers[id] ?? null, error: null };
        }
        const m = state.mothers[id];
        if (!m) return { data: null, error: null };
        const joined = { ...m, ashas: state.ashas[m.asha_id] ?? null };
        return { data: singleMode ? joined : [joined], error: null };
      }
      if (table === 'devices') return { data: [], error: null };
      if (table === 'event_log') return { data: null, error: null };
      if (table === 'chat_messages') {
        if (op === 'insert' && inserted) {
          const row: MsgRow = {
            id: `00000000-0000-4000-8000-00000000000${seq++}`,
            mother_id: inserted.mother_id as string,
            sender_id: inserted.sender_id as string,
            sender_role: inserted.sender_role as 'mother' | 'asha' | 'system',
            orig_lang: inserted.orig_lang as string,
            orig_text: inserted.orig_text as string,
            translations: (inserted.translations as Record<string, string>) ?? {},
            urgent: !!inserted.urgent,
            read_at: null,
            created_at: new Date(1700000000000 + seq * 1000).toISOString(),
          };
          state.messages.push(row);
          return { data: singleMode ? row : [row], error: null };
        }
        if (op === 'update') {
          for (const m of state.messages) {
            const matchEq = eqs.every(([k, v]) => (m as Record<string, unknown>)[k] === v);
            const matchIn = !inFilter || inFilter[1].includes((m as Record<string, unknown>)[inFilter[0]]);
            if (matchEq && matchIn) Object.assign(m, patch);
          }
          return { data: null, error: null };
        }
        const rows = state.messages
          .filter((m) => eqs.every(([k, v]) => (m as Record<string, unknown>)[k] === v))
          .slice()
          .reverse();
        return { data: rows, error: null };
      }
      return { data: null, error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      update: (p: Record<string, unknown>) => { op = 'update'; patch = p; return builder; },
      insert: (p: Record<string, unknown>) => { op = 'insert'; inserted = p; return builder; },
      eq: (k: string, v: unknown) => { eqs.push([k, v]); return builder; },
      in: (k: string, v: unknown[]) => { inFilter = [k, v]; return builder; },
      order: () => builder,
      limit: () => builder,
      single: () => run('single'),
      maybeSingle: () => run('maybeSingle'),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => run().then(res, rej),
    };
    return builder;
  };

  return { state, client: { from } as unknown as SupabaseClient };
}

let app: FastifyInstance;
afterEach(async () => { await app?.close(); });

async function setup() {
  const fake = makeFakeDb();
  const { config } = loadConfig({ NODE_ENV: 'test', JOBS_SECRET: 'jobs-secret-123456' });
  const translations: string[] = [];
  app = await buildApp(config, [], {
    db: fake.client,
    authenticate: async (req) => {
      if (req.headers.authorization === 'Bearer mother') { req.user = motherUser; return; }
      if (req.headers.authorization === 'Bearer asha') { req.user = ashaUser; return; }
      throw unauthorized();
    },
    sarvam: {
      models: { stt: 's', tts: 't', speaker: 'v', translate: 'tr' },
      speakerFor: () => 'v',
      stt: async () => ({ text: '', lang: 'hi' }),
      tts: async () => new Uint8Array([1]),
      translate: async (text, from, to) => {
        translations.push(`${from}>${to}`);
        return `[${to}] ${text}`;
      },
    },
  });
  return { fake, translations };
}

describe('Real-time translated chat & language sync', () => {
  it('PUT /me/lang updates language for both ASHA and Mother', async () => {
    const { fake } = await setup();

    const r1 = await app.inject({
      method: 'PUT', url: '/me/lang',
      headers: { authorization: 'Bearer asha' },
      payload: { lang: 'ta' },
    });
    expect(r1.statusCode).toBe(200);
    expect(r1.json()).toEqual({ ok: true, lang: 'ta' });
    expect(fake.state.profiles['u-asha']!.lang).toBe('ta');
    expect(fake.state.ashas[ASHA_ID]!.lang).toBe('ta');

    const r2 = await app.inject({
      method: 'PUT', url: '/me/lang',
      headers: { authorization: 'Bearer mother' },
      payload: { lang: 'mr' },
    });
    expect(r2.statusCode).toBe(200);
    expect(fake.state.profiles['u-mother']!.lang).toBe('mr');
    expect(fake.state.mothers[MOTHER_ID]!.lang).toBe('mr');
  });

  it('POST /chat/send translates to receiver language and returns full message', async () => {
    const { translations } = await setup();

    const res = await app.inject({
      method: 'POST', url: '/chat/send',
      headers: { authorization: 'Bearer mother' },
      payload: { text: 'नमस्ते दीदी', lang: 'hi' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(translations).toEqual(['hi>kn']);
    expect(body.message).toMatchObject({
      sender_role: 'mother',
      orig_lang: 'hi',
      orig_text: 'नमस्ते दीदी',
      translations: { hi: 'नमस्ते दीदी', kn: '[kn] नमस्ते दीदी' },
    });
  });

  it('GET /chat returns motherId and backfills missing translations when viewer switches language', async () => {
    const { translations } = await setup();

    await app.inject({
      method: 'POST', url: '/chat/send',
      headers: { authorization: 'Bearer mother' },
      payload: { text: 'कल जांच है', lang: 'hi' },
    });
    expect(translations).toEqual(['hi>kn']);

    // ASHA switches to English and opens chat with ?lang=en
    const res = await app.inject({
      method: 'GET', url: `/chat?motherId=${MOTHER_ID}&lang=en`,
      headers: { authorization: 'Bearer asha' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.motherId).toBe(MOTHER_ID);
    expect(body.lang).toBe('en');
    expect(translations).toEqual(['hi>kn', 'hi>en']);
    expect(body.messages[0].translations.en).toBe('[en] कल जांच है');
  });
});
