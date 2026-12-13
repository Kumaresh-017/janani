import type { SupabaseClient } from '@supabase/supabase-js';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/env.js';
import type { AuthUser } from '../src/lib/auth.js';
import { keywordAsk } from '../src/routes/asha.js';
import type { Claude, SchemeChatInput } from '../src/services/claude.js';
import { loadGovernmentSchemesScript } from '../src/services/schemeScript.js';

const MOTHER_ID = '11111111-1111-4111-8111-111111111111';
const ASHA_ID = '22222222-2222-4222-8222-222222222222';
const motherUser: AuthUser = { id: 'u-mother', role: 'mother', lang: 'ta', ashaId: null, motherId: MOTHER_ID };

function makeFakeDb() {
  const insertedMessages: Record<string, unknown>[] = [];
  const insertedAlerts: Record<string, unknown>[] = [];

  const from = (table: string) => {
    let op: 'select' | 'insert' = 'select';
    let inserted: Record<string, unknown> | null = null;
    const run = async (singleMode?: 'single' | 'maybeSingle') => {
      if (table === 'mothers') {
        const row = {
          id: MOTHER_ID,
          name: 'Lakshmi',
          state: 'TN',
          lang: 'ta',
          status: 'verified',
          asha_id: ASHA_ID,
          edd: '2027-03-15',
          edd_verified: true,
          rch_number: '1124532',
          gravida: 2,
          live_children: 1,
          age: 26,
          facts: { bpl: true, welfareCategory: true, govtEmployee: false },
          ashas: { id: ASHA_ID, name: 'Meena', lang: 'ta', user_id: 'u-asha' },
        };
        return { data: singleMode ? row : [row], error: null };
      }
      if (table === 'checkups') return { data: [], error: null };
      if (table === 'birth_plan') {
        return { data: singleMode ? { value: 'Hosur Government Hospital' } : [{ value: 'Hosur Government Hospital' }], error: null };
      }
      if (table === 'devices') return { data: [{ expo_push_token: 'ExponentPushToken[test]' }], error: null };
      if (table === 'chat_messages') {
        if (op === 'insert' && inserted) insertedMessages.push(inserted);
        return { data: inserted ?? [], error: null };
      }
      if (table === 'alerts') {
        if (op === 'insert' && inserted) insertedAlerts.push(inserted);
        return { data: inserted ?? [], error: null };
      }
      if (table === 'event_log') return { data: null, error: null };
      return { data: singleMode ? null : [], error: null };
    };
    const q = {
      select: () => q,
      insert: (row: Record<string, unknown>) => { op = 'insert'; inserted = row; return q; },
      eq: () => q,
      is: () => q,
      in: () => q,
      order: () => q,
      limit: () => q,
      single: () => run('single'),
      maybeSingle: () => run('maybeSingle'),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => run().then(res, rej),
    };
    return q;
  };

  return { db: { from } as unknown as SupabaseClient, insertedMessages, insertedAlerts };
}

describe('Government schemes chat script loader', () => {
  it('loads the saved 4-language script from content/schemes/government-schemes-chat-script.md', () => {
    const doc = loadGovernmentSchemesScript();
    expect(doc).toContain('Janani – Government Schemes Chat Script');
    expect(doc).toContain('டாக்டர் முத்துலட்சுமி ரெட்டி');
    expect(doc).toContain('ಪ್ರಸೂತಿ ಆರೈಕೆ ಯೋಜನೆ');
    expect(doc).toContain('प्रधानमंत्री मातृ वंदना योजना');
    expect(doc).toContain('मुख्यमंत्री श्रमिक सेवा प्रसूति सहायता योजना');
  });
});

describe('Ask fallback (no Claude): reviewed FAQs and scheme routing', () => {
  it('routes food and check-up questions to their FAQ', () => {
    expect(keywordAsk('Can I eat papaya?').faq).toBe('faq.food.papaya');
    expect(keywordAsk('why iron tablet').faq).toBe('faq.food.iron');
    expect(keywordAsk('how many check-ups do I need').faq).toBe('faq.checkups.howMany');
  });
  it('routes government scheme and money questions to scheme category', () => {
    expect(keywordAsk('Does the government give money for pregnancy?')).toEqual({ faq: null, escalate: false, category: 'scheme' });
    expect(keywordAsk('Tell me about PMMVY and Muthulakshmi scheme')).toEqual({ faq: null, escalate: false, category: 'scheme' });
    expect(keywordAsk('What documents do I need to apply?')).toEqual({ faq: null, escalate: false, category: 'scheme' });
  });
  it('never answers a medicine question; escalates instead', () => {
    expect(keywordAsk('which medicine for fever')).toEqual({ faq: null, escalate: true, category: 'medicine' });
  });
  it('says it does not know when nothing matches', () => {
    expect(keywordAsk('what is the cricket score')).toMatchObject({ faq: null, category: 'unknown' });
  });
});

describe('POST /ask government scheme enquiries with Claude + ASHA chat handoff', () => {
  let app: FastifyInstance | null = null;
  afterEach(async () => {
    if (app) { await app.close(); app = null; }
  });

  it('informs Claude with the saved script and mother profile, and hands off to Mother-ASHA chat only', async () => {
    const fake = makeFakeDb();
    let capturedInput: SchemeChatInput | null = null;
    const pushSend = vi.fn().mockResolvedValue({ ok: true });

    const fakeClaude: Claude = {
      ask: vi.fn().mockResolvedValue({ faq: null, escalate: false, category: 'scheme' }),
      answerScheme: vi.fn().mockImplementation(async (input: SchemeChatInput) => {
        capturedInput = input;
        return {
          reply: 'என்னால் நேரடியாக விண்ணப்பிக்க முடியாது. உங்கள் ஆஷா மீனாவிடம் சொல்லிவிட்டேன்.',
          handoffToAsha: true,
          ashaSummary: 'Lakshmi: Asked about maternity schemes. Help check documents: Aadhaar, linked bank account, MCP card.',
          closing: false,
        };
      }),
      answerGeneral: vi.fn().mockResolvedValue({ reply: '' }),
      summarize: vi.fn().mockResolvedValue(''),
      extractOnboarding: vi.fn().mockResolvedValue({ name: null, months: null, phone: null }),
      extractAshaVisit: vi.fn().mockResolvedValue({}),
      translate: vi.fn().mockImplementation(async (t: string) => t),
    };

    const { config } = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
    app = await buildApp(config, [], {
      authenticate: async (req) => { req.user = motherUser; },
      db: fake.db,
      claude: fakeClaude,
      push: { send: pushSend },
      voice: {
        stt: vi.fn(),
        tts: vi.fn(),
        translate: vi.fn().mockImplementation(async (text: string, _from: string, to: string) => `[${to}] ${text}`),
        models: { stt: 's', tts: 't', speaker: 'v', translate: 'tr' },
        speakerFor: () => 'v',
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/ask',
      payload: {
        text: 'எனக்காக நீங்கள் விண்ணப்பிக்க முடியுமா?',
        lang: 'ta',
        history: [{ role: 'mother', text: 'அரசாங்கம் பணம் கொடுக்குதா?' }],
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      danger: null,
      category: 'scheme',
      handoffSent: true,
      closing: false,
    });
    expect(body.reply).toContain('மீனா');

    // Verify Claude received the saved script file + verified mother profile
    expect(capturedInput).not.toBeNull();
    expect(capturedInput!.scriptDoc).toContain('டாக்டர் முத்துலட்சுமி ரெட்டி');
    expect(capturedInput!.profile).toMatchObject({
      name: 'Lakshmi',
      state: 'TN',
      verified: true,
      rchNumber: '1124532',
      gravida: 2,
      ashaName: 'Meena',
      nearbyHospital: 'Hosur Government Hospital',
    });

    // Verify Mother ↔ ASHA chat message was created (and NO alert row was created)
    expect(fake.insertedMessages).toHaveLength(1);
    expect(fake.insertedMessages[0]).toMatchObject({
      mother_id: MOTHER_ID,
      sender_role: 'mother',
      orig_lang: 'en',
      urgent: false,
    });
    expect((fake.insertedMessages[0]!.translations as Record<string, string>).ta).toContain('Lakshmi');
    expect(fake.insertedAlerts).toHaveLength(0);
    expect(pushSend).toHaveBeenCalledTimes(1);
  });

  it('gives a warm generic reply via Claude when the mother is not asking about policies/schemes', async () => {
    const fake = makeFakeDb();
    const answerScheme = vi.fn();
    const answerGeneral = vi.fn().mockResolvedValue({
      reply: 'வணக்கம் லக்ஷ்மி! நான் நலமாக இருக்கிறேன். நீங்கள் எப்படி இருக்கிறீர்கள்?',
      closing: false,
      escalate: false,
    });

    const fakeClaude: Claude = {
      ask: vi.fn().mockResolvedValue({ faq: null, escalate: false, category: 'unknown' }),
      answerScheme,
      answerGeneral,
      summarize: vi.fn().mockResolvedValue(''),
      extractOnboarding: vi.fn().mockResolvedValue({ name: null, months: null, phone: null }),
      extractAshaVisit: vi.fn().mockResolvedValue({}),
      translate: vi.fn().mockImplementation(async (t: string) => t),
    };

    const { config } = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
    app = await buildApp(config, [], {
      authenticate: async (req) => { req.user = motherUser; },
      db: fake.db,
      claude: fakeClaude,
      voice: {
        stt: vi.fn(),
        tts: vi.fn(),
        translate: vi.fn().mockImplementation(async (text: string) => text),
        models: { stt: 's', tts: 't', speaker: 'v', translate: 'tr' },
        speakerFor: () => 'v',
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/ask',
      payload: { text: 'வணக்கம் ஜனனி, எப்படி இருக்கீங்க?', lang: 'ta' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      danger: null,
      category: 'unknown',
      reply: 'வணக்கம் லக்ஷ்மி! நான் நலமாக இருக்கிறேன். நீங்கள் எப்படி இருக்கிறீர்கள்?',
      closing: false,
    });
    expect(answerGeneral).toHaveBeenCalledTimes(1);
    expect(answerScheme).not.toHaveBeenCalled();
    expect(fake.insertedMessages).toHaveLength(0);
    expect(fake.insertedAlerts).toHaveLength(0);
  });
});
