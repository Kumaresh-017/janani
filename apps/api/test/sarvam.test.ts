import { describe, expect, it } from 'vitest';
import { HttpError } from '../src/lib/errors.js';
import { fromSarvamCode, parseSpeakerMap, SarvamClient } from '../src/services/sarvam.js';

type Call = { url: string; init: RequestInit };

function fakeFetch(responses: (Response | Error)[]) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses.shift();
    if (!r) throw new Error('no more fake responses');
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch;
  return { fn, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const client = (f: typeof fetch, apiKey = 'test-key') =>
  new SarvamClient({ apiKey, sttModel: 'saaras:v3', ttsModel: 'bulbul:v3', speaker: 'kavya', translateModel: 'sarvam-translate:v1', fetch: f, retryDelayMs: 1 });

const code = async (p: Promise<unknown>) => {
  try { await p; return 'ok'; } catch (e) { return e instanceof HttpError ? `${e.statusCode}:${e.code}` : String(e); }
};

describe('Sarvam STT', () => {
  it('sends the clip as multipart with model, mode and language', async () => {
    const f = fakeFetch([json({ transcript: ' வணக்கம் ', language_code: 'ta-IN' })]);
    const out = await client(f.fn).stt(new Uint8Array(2000), 'audio/mp4', 'ta');
    expect(out).toEqual({ text: 'வணக்கம்', lang: 'ta' });
    const { url, init } = f.calls[0]!;
    expect(url).toBe('https://api.sarvam.ai/speech-to-text');
    expect((init.headers as Record<string, string>)['api-subscription-key']).toBe('test-key');
    const form = init.body as FormData;
    expect(form.get('model')).toBe('saaras:v3');
    expect(form.get('mode')).toBe('transcribe');
    expect(form.get('language_code')).toBe('ta-IN');
    expect((form.get('file') as File).name).toBe('clip.m4a');
  });
  it('auto-detects the language and maps Odia back from od-IN', async () => {
    const f = fakeFetch([json({ transcript: 'x', language_code: 'od-IN' })]);
    const out = await client(f.fn).stt(new Uint8Array(2000), 'audio/wav', 'auto');
    expect((f.calls[0]!.init.body as FormData).get('language_code')).toBe('unknown');
    expect(out.lang).toBe('or');
    expect(fromSarvamCode('xx-IN')).toBeNull();
  });
});

describe('Sarvam TTS', () => {
  it('asks for mp3 in the configured voice and decodes it', async () => {
    const f = fakeFetch([json({ audios: [Buffer.from('ID3fake').toString('base64')] })]);
    const mp3 = await client(f.fn).tts('नमस्ते', 'hi');
    expect(Buffer.from(mp3).toString()).toBe('ID3fake');
    const body = JSON.parse(String(f.calls[0]!.init.body));
    expect(body).toMatchObject({ text: 'नमस्ते', language_code: 'hi-IN', model: 'bulbul:v3', speaker: 'kavya', output_audio_codec: 'mp3' });
  });
  it('uses a per-language voice where one is set, at normal pace', async () => {
    const f = fakeFetch([json({ audios: ['AA=='] }), json({ audios: ['AA=='] })]);
    const c = new SarvamClient({ apiKey: 'k', sttModel: '', ttsModel: 'bulbul:v4-flash', speaker: 'roopa_hi_companion',
      speakerByLang: parseSpeakerMap(['en=roopa_en_conversational', 'xx=ignored', 'bad']), translateModel: '', fetch: f.fn });
    await c.tts('hello', 'en');
    await c.tts('வணக்கம்', 'ta');
    const [en, ta] = f.calls.map((x) => JSON.parse(String(x.init.body)));
    expect(en).toMatchObject({ speaker: 'roopa_en_conversational', model: 'bulbul:v4-flash', pace: 1 });
    expect(ta).toMatchObject({ speaker: 'roopa_hi_companion' });
    expect(parseSpeakerMap(['xx=a', 'bad'])).toEqual({});
  });
  it('refuses languages with no Bulbul voice without calling Sarvam', async () => {
    const f = fakeFetch([]);
    expect(await code(client(f.fn).tts('x', 'as'))).toBe('422:no_voice');
    expect(f.calls).toHaveLength(0);
  });
});

describe('Sarvam translate', () => {
  it('sends sarvam-translate fields and returns the text', async () => {
    const f = fakeFetch([json({ translated_text: 'नमस्ते', source_language_code: 'ta-IN' })]);
    expect(await client(f.fn).translate('வணக்கம்', 'ta', 'hi')).toBe('नमस्ते');
    expect(JSON.parse(String(f.calls[0]!.init.body))).toMatchObject({
      input: 'வணக்கம்', source_language_code: 'ta-IN', target_language_code: 'hi-IN', model: 'sarvam-translate:v1', mode: 'formal',
    });
  });
  it('skips the call when both languages are the same', async () => {
    const f = fakeFetch([]);
    expect(await client(f.fn).translate('hello', 'en', 'en')).toBe('hello');
    expect(f.calls).toHaveLength(0);
  });
});

describe('Sarvam errors', () => {
  it('retries once on a 5xx or network error, then succeeds', async () => {
    const f = fakeFetch([json({ error: 'x' }, 503), json({ translated_text: 'ok' })]);
    expect(await client(f.fn).translate('a', 'en', 'hi')).toBe('ok');
    const g = fakeFetch([new TypeError('fetch failed'), json({ translated_text: 'ok' })]);
    expect(await client(g.fn).translate('a', 'en', 'hi')).toBe('ok');
    expect(g.calls).toHaveLength(2);
  });
  it('maps failures to clear codes without leaking the key', async () => {
    expect(await code(client(fakeFetch([json({}, 429), json({}, 429)]).fn).translate('a', 'en', 'hi'))).toBe('503:upstream_busy');
    expect(await code(client(fakeFetch([json({}, 403)]).fn).translate('a', 'en', 'hi'))).toBe('502:upstream_auth');
    expect(await code(client(fakeFetch([json({ error: 'bad' }, 400)]).fn).translate('a', 'en', 'hi'))).toBe('502:upstream_rejected');
    expect(await code(client(fakeFetch([json({ nope: 1 })]).fn).translate('a', 'en', 'hi'))).toBe('502:upstream_invalid_response');
    expect(await code(client(fakeFetch([new TypeError('x'), new TypeError('x')]).fn).translate('a', 'en', 'hi'))).toBe('504:upstream_timeout');
    expect(await code(client(fakeFetch([]).fn, '').translate('a', 'en', 'hi'))).toBe('503:not_configured');
  });
});

describe('sarvam: out of credit', () => {
  it('maps 402 to upstream_no_credit without retrying', async () => {
    let calls = 0;
    const c = new SarvamClient({
      apiKey: 'k', sttModel: 's', ttsModel: 't', speaker: 'v', translateModel: 'x', retryDelayMs: 0,
      fetch: (async () => { calls++; return new Response('{"error":{"code":"insufficient_quota_error"}}', { status: 402 }); }) as typeof fetch,
    });
    await expect(c.tts('hi', 'hi')).rejects.toMatchObject({ statusCode: 503, code: 'upstream_no_credit' });
    expect(calls).toBe(1);
  });
});
