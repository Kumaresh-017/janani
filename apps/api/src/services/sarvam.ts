import { LANGS, type LangCode } from '@janani/shared';
import { HttpError } from '../lib/errors.js';

/**
 * Sarvam AI REST client: speech-to-text (Saaras), text-to-speech (Bulbul), translation.
 * Janani's voice is bulbul:v4-flash "roopa_hi_companion" (listening tests, 2026-12-10).
 * Lines must be written the way people speak, not in formal written language:
 * the register matters more for naturalness than the voice (docs/architecture.md §5).
 * Request shapes follow docs.sarvam.ai (checked 2026-12-10):
 * - STT: multipart file/model/mode/language_code → { transcript, language_code }
 * - TTS: JSON text/language_code/model/speaker/output_audio_codec → { audios: [base64] }
 * - Translate: JSON input/source_language_code/target_language_code/model → { translated_text }
 */
export type SarvamOptions = {
  apiKey: string;
  sttModel: string;
  ttsModel: string;
  speaker: string;
  /** Optional voice per language; others use `speaker`. */
  speakerByLang?: Partial<Record<LangCode, string>>;
  translateModel: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Wait before the single retry, ms. */
  retryDelayMs?: number;
};

/** Text limits from Sarvam's docs. */
export const TTS_MAX_CHARS = 2500;
export const TRANSLATE_MAX_CHARS = 2000;

/** Languages Bulbul can speak (11). Everything else is spoken by the phone, or shown as text. */
export const canSpeak = (lang: LangCode) => LANGS[lang].voice === 'sarvam';

/** "en=roopa_en_conversational,gu=pooja_gu_conversational" → { en: …, gu: … }. Unknown languages are ignored. */
export function parseSpeakerMap(pairs: readonly string[]): Partial<Record<LangCode, string>> {
  const out: Partial<Record<LangCode, string>> = {};
  for (const p of pairs) {
    const [k, v] = p.split('=').map((s) => s?.trim());
    if (k && v && k in LANGS) out[k as LangCode] = v;
  }
  return out;
}

/** Sarvam's code ("ta-IN", Odia "od-IN") back to ours. */
export function fromSarvamCode(code: string | null | undefined): LangCode | null {
  if (!code) return null;
  const hit = (Object.values(LANGS) as { code: LangCode; sarvam: string }[]).find((l) => l.sarvam === code);
  return hit?.code ?? null;
}

const AUDIO_EXT: Record<string, string> = {
  'audio/mp4': 'm4a', 'audio/m4a': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav',
  'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/amr': 'amr', 'audio/3gpp': '3gp',
};
export const STT_MIME_TYPES = Object.keys(AUDIO_EXT);

export class SarvamClient {
  private readonly base: string;
  private readonly fetchFn: typeof fetch;
  private readonly retryDelayMs: number;

  constructor(private readonly o: SarvamOptions) {
    this.base = (o.baseUrl ?? 'https://api.sarvam.ai').replace(/\/$/, '');
    this.fetchFn = o.fetch ?? fetch;
    this.retryDelayMs = o.retryDelayMs ?? 400;
  }

  /** The voice used for a language. Part of the audio cache key. */
  speakerFor(lang: LangCode): string {
    return this.o.speakerByLang?.[lang] ?? this.o.speaker;
  }

  get models() {
    return { stt: this.o.sttModel, tts: this.o.ttsModel, speaker: this.o.speaker, translate: this.o.translateModel };
  }

  /** Transcribe a short clip (under 30 s). lang 'auto' lets Sarvam detect it. */
  async stt(audio: Uint8Array, mime: string, lang: LangCode | 'auto'): Promise<{ text: string; lang: LangCode | null }> {
    const ext = AUDIO_EXT[mime.split(';')[0]!.trim().toLowerCase()] ?? 'm4a';
    const body = () => {
      const form = new FormData();
      form.append('file', new Blob([audio as Uint8Array<ArrayBuffer>], { type: mime }), `clip.${ext}`);
      form.append('model', this.o.sttModel);
      form.append('mode', 'transcribe');
      form.append('language_code', lang === 'auto' ? 'unknown' : LANGS[lang].sarvam);
      return form;
    };
    const res = await this.call<{ transcript: string; language_code?: string | null }>('stt', '/speech-to-text', body, 25_000);
    if (typeof res.transcript !== 'string') throw upstreamShape('stt');
    return { text: res.transcript.trim(), lang: lang === 'auto' ? fromSarvamCode(res.language_code) : lang };
  }

  /** Speak text in a Bulbul voice. Returns mp3 bytes. */
  async tts(text: string, lang: LangCode, opts: { pace?: number } = {}): Promise<Uint8Array> {
    if (!canSpeak(lang)) throw new HttpError(422, 'no_voice', `no Sarvam voice for ${lang}`, { fallback: 'device' });
    const payload = JSON.stringify({
      text,
      language_code: LANGS[lang].sarvam,
      model: this.o.ttsModel,
      ...(this.speakerFor(lang) ? { speaker: this.speakerFor(lang) } : {}),
      pace: opts.pace ?? 1, // normal pace: slowed speech sounded robotic in listening tests
      speech_sample_rate: 24000,
      output_audio_codec: 'mp3',
    });
    const res = await this.call<{ audios?: string[] }>('tts', '/text-to-speech', () => payload, 30_000, 'application/json');
    const b64 = res.audios?.[0];
    if (!b64) throw upstreamShape('tts');
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  async translate(text: string, from: LangCode, to: LangCode): Promise<string> {
    if (from === to) return text;
    const payload = JSON.stringify({
      input: text,
      source_language_code: LANGS[from].sarvam,
      target_language_code: LANGS[to].sarvam,
      model: this.o.translateModel,
      mode: 'formal', // the only mode sarvam-translate:v1 supports
      speaker_gender: 'Female',
      numerals_format: 'international',
    });
    const res = await this.call<{ translated_text?: string }>('translate', '/translate', () => payload, 20_000, 'application/json');
    if (typeof res.translated_text !== 'string') throw upstreamShape('translate');
    return res.translated_text;
  }

  /** POST with a timeout and one retry on 429, 5xx or a network error. */
  private async call<T>(
    op: string, path: string, body: () => BodyInit, timeoutMs: number, contentType?: string,
  ): Promise<T> {
    if (!this.o.apiKey) throw new HttpError(503, 'not_configured', 'SARVAM_API_KEY is not set');
    let lastStatus = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, this.retryDelayMs));
      let res: Response;
      try {
        res = await this.fetchFn(`${this.base}${path}`, {
          method: 'POST',
          headers: { 'api-subscription-key': this.o.apiKey, ...(contentType ? { 'content-type': contentType } : {}) },
          body: body(),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        lastStatus = 0;
        if (attempt === 0) continue;
        const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
        throw new HttpError(504, 'upstream_timeout', `sarvam ${op} ${timedOut ? 'timed out' : 'unreachable'}`, { service: 'sarvam' });
      }
      if (res.ok) {
        try {
          return (await res.json()) as T;
        } catch {
          // A 200 with a truncated/non-JSON body: retry once, then give up.
          if (attempt === 0) continue;
          throw upstreamShape(op);
        }
      }
      lastStatus = res.status;
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      if ((res.status === 429 || res.status >= 500) && attempt === 0) continue;
      if (res.status === 429) throw new HttpError(503, 'upstream_busy', `sarvam ${op} rate limited`, { service: 'sarvam', retryAfterSec: 5 });
      if (res.status === 402) throw new HttpError(503, 'upstream_no_credit', `sarvam ${op}: account out of credit`, { service: 'sarvam' });
      if (res.status === 401 || res.status === 403) throw new HttpError(502, 'upstream_auth', `sarvam ${op} rejected the API key (${res.status})`, { service: 'sarvam' });
      if (res.status === 400 || res.status === 422) throw new HttpError(502, 'upstream_rejected', `sarvam ${op} ${res.status}: ${detail}`, { service: 'sarvam' });
      throw new HttpError(502, 'upstream_failed', `sarvam ${op} ${res.status}: ${detail}`, { service: 'sarvam' });
    }
    throw new HttpError(502, 'upstream_failed', `sarvam ${op} failed (${lastStatus})`, { service: 'sarvam' });
  }
}

const upstreamShape = (op: string) => new HttpError(502, 'upstream_invalid_response', `sarvam ${op}: unexpected response shape`, { service: 'sarvam' });
