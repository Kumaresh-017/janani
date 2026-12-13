import { z } from 'zod';

/**
 * Server configuration from environment variables (the root .env).
 * Keys are optional in development so the server boots before every account exists;
 * in production a missing required key stops startup.
 */
const csv = z
  .string()
  .default('')
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean));
const bool = (def: boolean) =>
  z
    .enum(['true', 'false', '1', '0', ''])
    .default(def ? 'true' : 'false')
    .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
  PUBLIC_API_BASE_URL: z.string().default('http://localhost:8080'),

  SUPABASE_URL: z.string().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default(''),

  ELEVENLABS_API_KEY: z.string().default(''),
  ELEVENLABS_STT_MODEL: z.string().default('scribe_v2'),
  ELEVENLABS_TTS_MODEL: z.string().default('eleven_flash_v2_5'),
  /** Default ElevenLabs voice_id (Sarah — warm, clear female voice; override with any Indian voice ID). */
  ELEVENLABS_VOICE_ID: z.string().default('EXAVITQu4vr4xnSDxMaL'),
  /** Optional "ta=<voice_id>,hi=<voice_id>" overrides per language. */
  ELEVENLABS_VOICE_BY_LANG: csv,

  SARVAM_API_KEY: z.string().default(''),
  SARVAM_STT_MODEL: z.string().default('saaras:v3'),
  SARVAM_TTS_MODEL: z.string().default('bulbul:v4-flash'),
  SARVAM_TTS_SPEAKER: z.string().default('roopa_hi_companion'),
  /** "en=roopa_en_conversational,gu=pooja_gu_conversational": a different voice for some languages */
  SARVAM_TTS_SPEAKER_BY_LANG: csv,
  SARVAM_TRANSLATE_MODEL: z.string().default('sarvam-translate:v1'),

  ANTHROPIC_API_KEY: z.string().default(''),
  ANTHROPIC_MODEL: z.string().default('claude-opus-5-5'),

  GOOGLE_TRANSLATE_API_KEY: z.string().default(''),

  TWILIO_ACCOUNT_SID: z.string().default(''),
  TWILIO_AUTH_TOKEN: z.string().default(''),
  TWILIO_FROM_NUMBER: z.string().default(''),
  TWILIO_MESSAGING_SERVICE_SID: z.string().default(''),
  TWILIO_TRIAL: bool(true),
  TWILIO_VERIFIED_NUMBERS: csv,

  EXPO_ACCESS_TOKEN: z.string().default(''),

  JOBS_SECRET: z.string().default(''),
  LOC_TOKEN_SECRET: z.string().default(''),

  LOC_TOKEN_TTL_MIN: z.coerce.number().int().positive().default(120),
  SOS_ESCALATION_SECONDS: z.coerce.number().int().positive().default(180),
  CHAT_SMS_FALLBACK_MIN: z.coerce.number().int().positive().default(10),
  DEMO_MODE: bool(true),
  DEMO_EMERGENCY_NUMBER: z.string().default(''),
});

export type Config = z.infer<typeof schema>;

/** Keys needed for the full product. Reported by name only, never by value. */
const REQUIRED: (keyof Config)[] = [
  'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ELEVENLABS_API_KEY', 'ANTHROPIC_API_KEY',
  'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_NUMBER', 'EXPO_ACCESS_TOKEN',
  'JOBS_SECRET', 'LOC_TOKEN_SECRET',
];

export function loadConfig(source: NodeJS.ProcessEnv = process.env): { config: Config; missing: string[] } {
  const config = schema.parse(source);
  const missing: string[] = REQUIRED.filter((k) => !config[k]);
  if (config.DEMO_MODE && !config.DEMO_EMERGENCY_NUMBER) missing.push('DEMO_EMERGENCY_NUMBER');
  if (config.NODE_ENV === 'production' && missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  return { config, missing };
}

/** Every secret value, so the logger can scrub them from any message. */
export function secretValues(c: Config): string[] {
  return [c.SUPABASE_SERVICE_ROLE_KEY, c.ELEVENLABS_API_KEY, c.SARVAM_API_KEY, c.ANTHROPIC_API_KEY, c.GOOGLE_TRANSLATE_API_KEY, c.TWILIO_AUTH_TOKEN,
    c.EXPO_ACCESS_TOKEN, c.JOBS_SECRET, c.LOC_TOKEN_SECRET].filter((v) => v.length >= 8);
}
