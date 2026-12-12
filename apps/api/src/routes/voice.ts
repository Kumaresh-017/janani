import { checkSafety, LANG_CODES, type LangCode } from '@janani/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { canSpeak, STT_MIME_TYPES, TRANSLATE_MAX_CHARS, TTS_MAX_CHARS } from '../services/sarvam.js';
import { TTS_URL_TTL_SEC } from '../services/ttsCache.js';

const Lang = z.enum(LANG_CODES);
const MAX_CLIP_BYTES = 5 * 1024 * 1024; // matches the `voice` bucket limit; a 30 s m4a is ~250 KB
const MIN_CLIP_BYTES = 800; // anything smaller is an empty recording

const SafetyOut = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('danger'), category: z.string() }),
    z.object({ kind: z.literal('sos'), category: z.literal('labour') }),
    z.object({ kind: z.literal('selfHarm') }),
    z.object({ kind: z.literal('medical') }),
    z.object({ kind: z.literal('lowMood') }),
  ])
  .nullable();

/** Voice routes: every one needs a login and is rate limited per login. */
export async function voiceRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { sarvam, tts, authenticate } = app.deps;
  const limit = (max: number) => ({ rateLimit: { max, timeWindow: '1 minute' } });

  // Raw audio bodies: the app uploads the m4a file as-is, language in the query string.
  app.addContentTypeParser(
    [...STT_MIME_TYPES, 'application/octet-stream'],
    { parseAs: 'buffer', bodyLimit: MAX_CLIP_BYTES },
    (_req, body, done) => done(null, body),
  );

  r.post(
    '/stt',
    {
      config: limit(40),
      preHandler: authenticate,
      schema: {
        querystring: z.object({
          lang: z.union([Lang, z.literal('auto')]).default('auto'),
          /** Question being answered (e.g. bloodDonor), so expected answers are not taken as danger. */
          q: z.string().max(40).optional(),
        }),
        response: {
          200: z.object({
            text: z.string(),
            lang: Lang.nullable(),
            safety: SafetyOut,
            ms: z.number(),
          }),
        },
      },
    },
    async (req) => {
      const started = Date.now();
      const body = req.body as Buffer | undefined;
      const mime = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
      if (!Buffer.isBuffer(body)) throw new HttpError(415, 'unsupported_media', 'send the clip as audio/* (m4a, aac, wav, mp3)');
      if (body.byteLength < MIN_CLIP_BYTES) throw new HttpError(400, 'audio_too_short', `clip is ${body.byteLength} bytes`);
      const { lang, q } = req.query;
      const out = await sarvam.stt(new Uint8Array(body), mime === 'application/octet-stream' ? 'audio/mp4' : mime, lang);
      // The phone checks first; this is the second net, using the language actually heard.
      const safetyLang: LangCode = out.lang ?? (lang === 'auto' ? 'en' : lang);
      const safety = out.text ? checkSafety(out.text, safetyLang, q) : null;
      const ms = Date.now() - started;
      req.log.info({ lang, heard: out.lang, bytes: body.byteLength, chars: out.text.length, safety: safety?.kind ?? null, ms }, 'stt');
      return { text: out.text, lang: out.lang, safety, ms };
    },
  );

  r.post(
    '/tts',
    {
      config: limit(60),
      preHandler: authenticate,
      schema: {
        body: z.object({
          text: z.string().trim().min(1).max(TTS_MAX_CHARS),
          lang: Lang,
          pace: z.number().min(0.6).max(1.4).default(1),
        }),
        response: {
          200: z.object({ url: z.string().url(), cached: z.boolean(), expiresInSec: z.number() }),
        },
      },
    },
    async (req) => {
      const { text, lang, pace } = req.body;
      if (!canSpeak(lang)) {
        // Not an error for the app: it falls back to the phone's own voice, then text.
        throw new HttpError(422, 'no_voice', `no Sarvam voice for ${lang}`, { fallback: 'device' });
      }
      const m = sarvam.models;
      const started = Date.now();
      const out = await tts({ text, lang, pace, model: m.tts, speaker: sarvam.speakerFor(lang) });
      req.log.info({ lang, chars: text.length, cached: out.cached, ms: Date.now() - started }, 'tts');
      return { url: out.url, cached: out.cached, expiresInSec: TTS_URL_TTL_SEC };
    },
  );

  r.post(
    '/translate',
    {
      config: limit(60),
      preHandler: authenticate,
      schema: {
        body: z.object({ text: z.string().trim().min(1).max(TRANSLATE_MAX_CHARS), from: Lang, to: Lang }),
        response: { 200: z.object({ text: z.string(), from: Lang, to: Lang }) },
      },
    },
    async (req) => {
      const { text, from, to } = req.body;
      const started = Date.now();
      const out = await sarvam.translate(text, from, to);
      req.log.info({ from, to, chars: text.length, ms: Date.now() - started }, 'translate');
      return { text: out, from, to };
    },
  );
}
