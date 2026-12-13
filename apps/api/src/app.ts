import type { SupabaseClient } from '@supabase/supabase-js';
import { ashaRoutes } from './routes/asha.js';
import { makeClaude, type Claude } from './services/claude.js';
import { createHash, randomUUID } from 'node:crypto';
import rateLimit from '@fastify/rate-limit';
import { LANG_CODES, REVIEWED_LANGS } from '@janani/shared';
import Fastify, { LogController, type FastifyInstance } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import { secretValues, type Config } from './env.js';
import { makeAuthenticator, makeDirectory, makeTokenVerifier, type Authenticator } from './lib/auth.js';
import { HttpError } from './lib/errors.js';
import { loggerOptions } from './lib/logger.js';
import { adminClient } from './lib/supabase.js';
import { homeRoutes } from './routes/home.js';
import { jobsRoutes } from './routes/jobs.js';
import { locRoutes } from './routes/loc.js';
import { onboardingRoutes } from './routes/onboarding.js';
import { sosRoutes } from './routes/sos.js';
import { twilioRoutes } from './routes/twilio.js';
import { voiceRoutes } from './routes/voice.js';
import { supabaseDeviceStore, type DeviceStore } from './services/devices.js';
import { makeEventLog, type EventLog } from './services/eventLog.js';
import { supabaseHomeStore, type HomeStore } from './services/home.js';
import { supabaseMotherStore, type MotherStore } from './services/mothers.js';
import { makeExpoPush, type Push } from './services/push.js';
import { makeSos, supabaseSosStore, type SosEngine, type SosStore } from './services/sos.js';
import { makeTwilioCalls, makeTwilioSms, type Calls, type Sms } from './services/twilio.js';
import { ElevenLabsClient } from './services/elevenlabs.js';
import { parseSpeakerMap, SarvamClient } from './services/sarvam.js';
import { createTranslator } from './services/translate.js';
import { makeTtsCache, supabaseBlobStore, type TtsKeyInput } from './services/ttsCache.js';

/** Everything routes use. Built from config; tests pass fakes. */
export type Deps = {
  authenticate: Authenticator;
  sarvam: Pick<SarvamClient, 'stt' | 'tts' | 'translate' | 'models' | 'speakerFor'>;
  tts: (k: TtsKeyInput) => Promise<{ url: string; cached: boolean; path: string }>;
  events: EventLog;
  /** Mothers, contacts, check-ups and uploads (null without Supabase keys). */
  mothers: MotherStore | null;
  /** Home bundle, check-ups, birth plan, papers (null without Supabase keys). */
  home: HomeStore | null;
  sms: Sms;
  calls: Calls;
  push: Push;
  /** SOS rows, contacts, pings, alerts (null without Supabase keys). */
  sosStore: SosStore | null;
  sos: SosEngine | null;
  devices: DeviceStore | null;
  /** Raw admin client for the ASHA/chat routes (null without Supabase keys). */
  db: SupabaseClient | null;
  claude: Claude | null;
};

declare module 'fastify' {
  interface FastifyInstance {
    config: Config;
    deps: Deps;
  }
}

const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

export async function buildApp(config: Config, missing: string[] = [], overrides: Partial<Deps> = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: loggerOptions(config),
    // Reuse the caller's request id (the app sends one) so app logs and server logs line up.
    genReqId: (req) => {
      const h = req.headers['x-request-id'];
      return typeof h === 'string' && REQUEST_ID.test(h) ? h : randomUUID();
    },
    logController: new LogController({
      requestIdLogLabel: 'reqId',
      // Health checks and the every-minute cron sweep would drown the log.
      disableRequestLogging: (req) => req.url === '/healthz' || req.url === '/jobs/sweep',
    }),
    trustProxy: true, // behind reverse proxy (e.g. cloudflared): correct client IP and protocol
    bodyLimit: 1024 * 1024, // JSON bodies; audio routes set their own limit
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('config', config);

  const db = adminClient(config);
  const claude = overrides.claude !== undefined ? overrides.claude : makeClaude(config.ANTHROPIC_API_KEY, config.ANTHROPIC_MODEL);
  const useSarvamFallback = !config.ELEVENLABS_API_KEY && !!config.SARVAM_API_KEY;
  const googleTranslator = createTranslator({
    googleApiKey: config.GOOGLE_TRANSLATE_API_KEY || undefined,
    claude,
  });
  const sarvam = overrides.sarvam ?? (useSarvamFallback
    ? new SarvamClient({
        apiKey: config.SARVAM_API_KEY,
        sttModel: config.SARVAM_STT_MODEL,
        ttsModel: config.SARVAM_TTS_MODEL,
        speaker: config.SARVAM_TTS_SPEAKER,
        speakerByLang: parseSpeakerMap(config.SARVAM_TTS_SPEAKER_BY_LANG),
        translateModel: config.SARVAM_TRANSLATE_MODEL,
      })
    : new ElevenLabsClient({
        apiKey: config.ELEVENLABS_API_KEY,
        sttModel: config.ELEVENLABS_STT_MODEL,
        ttsModel: config.ELEVENLABS_TTS_MODEL,
        voiceId: config.ELEVENLABS_VOICE_ID,
        voiceByLang: parseSpeakerMap(config.ELEVENLABS_VOICE_BY_LANG),
        translateFn: (t, f, to) => googleTranslator(t, f, to),
      }));
  const deps: Deps = {
    authenticate: overrides.authenticate ?? makeAuthenticator(
      config.SUPABASE_URL ? makeTokenVerifier(config.SUPABASE_URL) : null,
      db ? makeDirectory(db) : null,
    ),
    sarvam,
    tts: overrides.tts ?? (db
      ? makeTtsCache(supabaseBlobStore(db, 'tts'), (k) => sarvam.tts(k.text, k.lang, { pace: k.pace }))
      : async () => { throw new HttpError(503, 'not_configured', 'Supabase storage is not configured'); }),
    events: overrides.events ?? makeEventLog(db, app.log, secretValues(config)),
    mothers: overrides.mothers !== undefined ? overrides.mothers : db ? supabaseMotherStore(db) : null,
    home: overrides.home !== undefined ? overrides.home : db ? supabaseHomeStore(db) : null,
    sms: overrides.sms ?? makeTwilioSms(config),
    calls: overrides.calls ?? makeTwilioCalls(config),
    push: overrides.push ?? makeExpoPush(config.EXPO_ACCESS_TOKEN),
    sosStore: overrides.sosStore !== undefined ? overrides.sosStore : db ? supabaseSosStore(db, config.SUPABASE_URL) : null,
    sos: null,
    devices: overrides.devices !== undefined ? overrides.devices : db ? supabaseDeviceStore(db) : null,
    db: overrides.db !== undefined ? overrides.db : db,
    claude,
  };
  if (deps.sosStore) {
    deps.sos = overrides.sos ?? makeSos({ store: deps.sosStore, sms: deps.sms, calls: deps.calls, push: deps.push, events: deps.events, log: app.log, config });
  }
  app.decorate('deps', deps);

  app.addHook('onSend', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });

  app.setErrorHandler((err, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({
        error: 'invalid_request',
        reqId: req.id,
        issues: err.validation.map((v) => ({ path: v.instancePath, message: v.message })),
      });
    }
    if (err instanceof HttpError) {
      const level = err.statusCode >= 500 ? 'error' : 'info';
      req.log[level]({ code: err.code, reason: err.message, ...err.extra }, 'request failed');
      return reply.code(err.statusCode).send({ error: err.code, reqId: req.id, ...err.extra });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 429) return reply.code(429).send({ error: 'rate_limited', reqId: req.id, retryAfterSec: 60 });
    if (status && status >= 400 && status < 500) {
      // Fastify's own client errors: bad JSON, wrong content type, body too large.
      const code = (err as { code?: string }).code ?? 'bad_request';
      return reply.code(status).send({ error: code.replace(/^FST_ERR_/, '').toLowerCase(), reqId: req.id });
    }
    if (isResponseSerializationError(err)) req.log.error({ err }, 'response did not match its schema');
    else req.log.error({ err }, 'unhandled error');
    return reply.code(500).send({ error: 'internal', reqId: req.id });
  });

  app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'not_found', reqId: req.id }));

  // Per-login limits protect the Sarvam and Claude credit. The key is a hash of the
  // bearer token (one per login session), else the client IP.
  await app.register(rateLimit, {
    global: false,
    keyGenerator: (req) => {
      const h = req.headers.authorization;
      return typeof h === 'string' && h.length > 20
        ? `t:${createHash('sha256').update(h).digest('hex').slice(0, 24)}`
        : `ip:${req.ip}`;
    },
    errorResponseBuilder: (_req, ctx) => Object.assign(new Error('rate limited'), { statusCode: 429, ttl: ctx.ttl }),
  });

  if (missing.length) {
    app.log.warn({ missing }, 'running with missing environment variables (development only)');
  }

  app.get(
    '/healthz',
    {
      schema: {
        response: {
          200: z.object({
            ok: z.literal(true),
            service: z.literal('janani-api'),
            env: z.string(),
            demoMode: z.boolean(),
            languages: z.number(),
            reviewedLanguages: z.array(z.string()),
            configured: z.boolean(),
          }),
        },
      },
    },
    async () => ({
      ok: true as const,
      service: 'janani-api' as const,
      env: config.NODE_ENV,
      demoMode: config.DEMO_MODE,
      languages: LANG_CODES.length,
      reviewedLanguages: [...REVIEWED_LANGS],
      // Names of missing keys stay in the server log; the public endpoint only says yes/no.
      configured: missing.length === 0,
    }),
  );

  await app.register(voiceRoutes);
  await app.register(jobsRoutes);
  await app.register(onboardingRoutes);
  await app.register(homeRoutes);
  await app.register(sosRoutes);
  await app.register(locRoutes);
  await app.register(twilioRoutes);
  await app.register(ashaRoutes);

  return app;
}
