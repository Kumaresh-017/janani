import { LANGS, type LangCode } from '@janani/shared';
import { HttpError } from '../lib/errors.js';

/** Text limits for TTS and translation endpoints. */
export const TTS_MAX_CHARS = 2500;
export const TRANSLATE_MAX_CHARS = 2000;

/** Languages with a cloud TTS voice. Everything else is spoken by the phone, or shown as text. */
export const canSpeak = (lang: LangCode) => LANGS[lang].voice === 'cloud';

/** "en=<voice_id>,ta=<voice_id>" → { en: …, ta: … }. Unknown languages are ignored. */
export function parseSpeakerMap(pairs: readonly string[]): Partial<Record<LangCode, string>> {
  const out: Partial<Record<LangCode, string>> = {};
  for (const p of pairs) {
    const [k, v] = p.split('=').map((s) => s?.trim());
    if (k && v && k in LANGS) out[k as LangCode] = v;
  }
  return out;
}

/**
 * ElevenLabs REST client: speech-to-text (Scribe v2) and text-to-speech (Flash v2.5).
 *
 * Translation is delegated to `translateFn` (Google Translate with Claude fallback),
 * since ElevenLabs does not provide a standalone text-to-text translation endpoint.
 */
export type ElevenLabsOptions = {
  apiKey: string;
  sttModel: string;
  ttsModel: string;
  voiceId: string;
  /** Optional voice_id per language; others use `voiceId`. */
  voiceByLang?: Partial<Record<LangCode, string>>;
  /** Delegate for text-to-text translation (e.g. Claude). */
  translateFn?: (text: string, from: LangCode, to: LangCode) => Promise<string>;
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Wait before the single retry, ms. */
  retryDelayMs?: number;
};

/** Map ElevenLabs Scribe ISO 639-3 / ISO 639-1 language codes back to our LangCode. */
const ISO3_TO_LANG: Record<string, LangCode> = {
  eng: 'en', hin: 'hi', tam: 'ta', mar: 'mr', kan: 'kn',
};

export function fromElevenLabsCode(code: string | null | undefined): LangCode | null {
  if (!code) return null;
  const c = code.trim().toLowerCase().split('-')[0]!;
  if (c in LANGS) return c as LangCode;
  return ISO3_TO_LANG[c] ?? null;
}

/** ISO 639-1 hint for ElevenLabs Scribe STT. */
function toElevenLabsSttLang(lang: LangCode): string {
  return lang;
}

const AUDIO_EXT: Record<string, string> = {
  'audio/mp4': 'm4a', 'audio/m4a': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav',
  'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/amr': 'amr', 'audio/3gpp': '3gp',
};

export const STT_MIME_TYPES = Object.keys(AUDIO_EXT);

export class ElevenLabsClient {
  private readonly base: string;
  private readonly fetchFn: typeof fetch;
  private readonly retryDelayMs: number;

  constructor(private readonly o: ElevenLabsOptions) {
    this.base = (o.baseUrl ?? 'https://api.elevenlabs.io').replace(/\/$/, '');
    this.fetchFn = o.fetch ?? fetch;
    this.retryDelayMs = o.retryDelayMs ?? 400;
  }

  /** The voice_id used for a language. Part of the audio cache key. */
  speakerFor(lang: LangCode): string {
    return this.o.voiceByLang?.[lang] ?? this.o.voiceId;
  }

  get models() {
    return { stt: this.o.sttModel, tts: this.o.ttsModel, speaker: this.o.voiceId, translate: 'claude' };
  }

  /** Transcribe audio with ElevenLabs Scribe v2. lang 'auto' lets Scribe auto-detect. */
  async stt(audio: Uint8Array, mime: string, lang: LangCode | 'auto'): Promise<{ text: string; lang: LangCode | null }> {
    const ext = AUDIO_EXT[mime.split(';')[0]!.trim().toLowerCase()] ?? 'm4a';
    const body = () => {
      const form = new FormData();
      form.append('file', new Blob([audio as Uint8Array<ArrayBuffer>], { type: mime }), `clip.${ext}`);
      form.append('model_id', this.o.sttModel);
      if (lang !== 'auto') form.append('language_code', toElevenLabsSttLang(lang));
      return form;
    };
    const res = await this.callJson<{ text?: string; language_code?: string | null }>('stt', '/v1/speech-to-text', body, 25_000);
    if (typeof res.text !== 'string') throw upstreamShape('stt');
    return { text: res.text.trim(), lang: lang === 'auto' ? fromElevenLabsCode(res.language_code) : lang };
  }

  /** Speak text with ElevenLabs Flash v2.5. Returns mp3 bytes. */
  async tts(text: string, lang: LangCode, opts: { pace?: number } = {}): Promise<Uint8Array> {
    if (!canSpeak(lang)) throw new HttpError(422, 'no_voice', `no ElevenLabs voice for ${lang}`, { fallback: 'device' });
    const voiceId = this.speakerFor(lang);
    const speed = Math.max(0.7, Math.min(1.2, opts.pace ?? 1));
    const payload = JSON.stringify({
      text,
      model_id: this.o.ttsModel,
      voice_settings: { stability: 0.5, similarity_boost: 0.75, speed },
    });
    const path = `/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_22050_32`;
    return this.callBytes('tts', path, () => payload, 30_000, 'application/json');
  }

  /** Translate text via delegated translator (Claude). */
  async translate(text: string, from: LangCode, to: LangCode): Promise<string> {
    if (from === to) return text;
    if (!this.o.translateFn) {
      throw new HttpError(503, 'not_configured', 'Translation requires ANTHROPIC_API_KEY when using ElevenLabs');
    }
    return this.o.translateFn(text, from, to);
  }

  private async callJson<T>(
    op: string, path: string, body: () => BodyInit, timeoutMs: number, contentType?: string,
  ): Promise<T> {
    const res = await this.request(op, path, body, timeoutMs, contentType);
    try {
      return (await res.json()) as T;
    } catch {
      throw upstreamShape(op);
    }
  }

  private async callBytes(
    op: string, path: string, body: () => BodyInit, timeoutMs: number, contentType?: string,
  ): Promise<Uint8Array> {
    const res = await this.request(op, path, body, timeoutMs, contentType, 'audio/mpeg');
    const buf = new Uint8Array(await res.arrayBuffer());
    if (!buf.byteLength) throw upstreamShape(op);
    return buf;
  }

  /** POST with timeout and one retry on 429, 5xx, or network error. */
  private async request(
    op: string, path: string, body: () => BodyInit, timeoutMs: number, contentType?: string, accept?: string,
  ): Promise<Response> {
    if (!this.o.apiKey) throw new HttpError(503, 'not_configured', 'ELEVENLABS_API_KEY is not set');
    let lastStatus = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, this.retryDelayMs));
      let res: Response;
      try {
        res = await this.fetchFn(`${this.base}${path}`, {
          method: 'POST',
          headers: {
            'xi-api-key': this.o.apiKey,
            ...(contentType ? { 'content-type': contentType } : {}),
            ...(accept ? { accept } : {}),
          },
          body: body(),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        lastStatus = 0;
        if (attempt === 0) continue;
        const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
        throw new HttpError(504, 'upstream_timeout', `elevenlabs ${op} ${timedOut ? 'timed out' : 'unreachable'}`, { service: 'elevenlabs' });
      }
      if (res.ok) return res;
      lastStatus = res.status;
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      if ((res.status === 429 || res.status >= 500) && attempt === 0) continue;
      if (res.status === 429) throw new HttpError(503, 'upstream_busy', `elevenlabs ${op} rate limited`, { service: 'elevenlabs', retryAfterSec: 5 });
      if (res.status === 402) throw new HttpError(503, 'upstream_no_credit', `elevenlabs ${op}: account out of credit`, { service: 'elevenlabs' });
      if (res.status === 401 || res.status === 403) throw new HttpError(502, 'upstream_auth', `elevenlabs ${op} rejected the API key (${res.status})`, { service: 'elevenlabs' });
      if (res.status === 400 || res.status === 422) throw new HttpError(502, 'upstream_rejected', `elevenlabs ${op} ${res.status}: ${detail}`, { service: 'elevenlabs' });
      throw new HttpError(502, 'upstream_failed', `elevenlabs ${op} ${res.status}: ${detail}`, { service: 'elevenlabs' });
    }
    throw new HttpError(502, 'upstream_failed', `elevenlabs ${op} failed (${lastStatus})`, { service: 'elevenlabs' });
  }
}

const upstreamShape = (op: string) =>
  new HttpError(502, 'upstream_invalid_response', `elevenlabs ${op}: unexpected response shape`, { service: 'elevenlabs' });
