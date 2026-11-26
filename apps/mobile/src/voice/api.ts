import { z } from 'zod';

import type { Language } from '@/i18n';
import { getSupabase } from '@/lib/supabase';

/** Client for the voice Edge Functions. No API keys here: the functions hold them. */

const sttResponse = z.object({
  text: z.string(),
  // Sarvam returns no transcript confidence, so this is null today (hard rule 6: read back).
  confidence: z.number().min(0).max(1).nullable(),
  detectedLanguage: z.string().nullable(),
  latencyMs: z.number(),
});
export type Transcript = z.infer<typeof sttResponse> & { roundTripMs: number };

const ttsResponse = z.object({
  audioBase64: z.string().min(1),
  mimeType: z.literal('audio/wav'),
  sampleRate: z.number(),
  latencyMs: z.number(),
});
export type Speech = z.infer<typeof ttsResponse> & { roundTripMs: number };

async function invoke<T>(name: 'stt' | 'tts', body: object, schema: z.ZodType<T>) {
  const started = Date.now();
  const { data, error } = await getSupabase().functions.invoke<unknown>(name, { body });
  const roundTripMs = Date.now() - started;
  if (error) {
    let detail = error.message;
    const response: unknown = error.context;
    if (response instanceof Response) {
      detail = `${response.status} ${await response.text().catch(() => '')}`;
    }
    throw new Error(`${name} failed: ${detail}`);
  }
  return { ...schema.parse(data), roundTripMs };
}

export function transcribe(
  wavBase64: string,
  language: Language,
  dictionary: string[] = [],
): Promise<Transcript> {
  return invoke('stt', { audio: wavBase64, language, dictionary }, sttResponse);
}

/**
 * Languages the tts function can speak. Sarvam has no Assamese voice, so `tts` refuses 'as'
 * (422 language_not_supported) and the app shows the text instead.
 */
export const SPOKEN_LANGUAGES: readonly Language[] = ['hi', 'en'];

export function canSpeak(language: Language): boolean {
  return SPOKEN_LANGUAGES.includes(language);
}

export function synthesize(text: string, language: Language): Promise<Speech> {
  return invoke('tts', { text, language }, ttsResponse);
}
