import type { LangCode } from '@janani/shared';
import type { Claude } from './claude.js';
import type { SarvamClient } from './sarvam.js';

export type TranslatorFn = (text: string, from: LangCode | 'auto', to: LangCode) => Promise<string>;

export type TranslatorOptions = {
  googleApiKey?: string;
  sarvam?: Pick<SarvamClient, 'translate'> | null;
  claude?: Pick<Claude, 'translate'> | null;
  fetch?: typeof fetch;
  maxCacheSize?: number;
};

// Script regexes for our 5 supported languages so we can detect untranslated / poisoned cache entries.
const SCRIPT_RE: Record<LangCode, RegExp> = {
  en: /[A-Za-z]/,
  hi: /[\u0900-\u097F]/, // Devanagari
  mr: /[\u0900-\u097F]/, // Devanagari
  ta: /[\u0B80-\u0BFF]/, // Tamil
  kn: /[\u0C80-\u0CFF]/, // Kannada
};

/**
 * Returns true if `text` contains at least one character from the target language's script.
 */
export function hasTargetScript(text: string, lang: LangCode): boolean {
  return SCRIPT_RE[lang].test(text);
}

/**
 * Infers the most likely source LangCode from the Unicode script of `text`, falling back to `fallback`.
 */
export function detectScriptLang(text: string, fallback: LangCode): LangCode {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn';
  if (/[\u0900-\u097F]/.test(text)) return fallback === 'mr' ? 'mr' : 'hi';
  if (/[A-Za-z]/.test(text)) return 'en';
  return fallback;
}

/**
 * Returns true when an existing cached translation is missing or looks poisoned
 * (e.g. saved equal to `origText` after a failed translation attempt across differing languages/scripts).
 */
export function needsRetranslation(
  origText: string,
  origLang: string,
  targetLang: LangCode,
  existing?: string | null,
): boolean {
  const cleanOrig = origText.trim();
  if (!cleanOrig) return false;
  if (origLang === targetLang) return false;
  const cleanExisting = existing?.trim() ?? '';
  if (!cleanExisting) return true;
  if (cleanExisting === cleanOrig) {
    // If the target language uses a distinct script and the cached value has none of it, it was poisoned.
    if (!hasTargetScript(cleanExisting, targetLang)) return true;
  }
  return false;
}

/**
 * Google Translate REST client with optional Cloud v2 API key or keyless HTTPS endpoint,
 * plus in-memory caching and Sarvam/Claude fallbacks.
 */
export function createTranslator(opts: TranslatorOptions = {}): TranslatorFn {
  const fetchFn = opts.fetch ?? fetch;
  const maxCache = opts.maxCacheSize ?? 2000;
  const cache = new Map<string, string>();

  const cacheSet = (key: string, val: string) => {
    if (cache.size >= maxCache) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, val);
  };

  async function googleCloudV2(text: string, from: LangCode | 'auto', to: LangCode, apiKey: string): Promise<string> {
    const body: Record<string, string> = { q: text, target: to, format: 'text' };
    if (from !== 'auto') body.source = from;
    const res = await fetchFn(
      `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!res.ok) throw new Error(`google translate v2 failed (${res.status})`);
    const json = (await res.json()) as { data?: { translations?: { translatedText?: string }[] } };
    const out = json.data?.translations?.[0]?.translatedText?.trim();
    if (!out) throw new Error('google translate v2 empty response');
    return out;
  }

  async function googleGtx(text: string, from: LangCode | 'auto', to: LangCode): Promise<string> {
    const qs = new URLSearchParams({
      client: 'gtx',
      sl: from,
      tl: to,
      dt: 't',
      q: text,
    });
    const res = await fetchFn(`https://translate.googleapis.com/translate_a/single?${qs.toString()}`, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`google translate gtx failed (${res.status})`);
    const data = (await res.json()) as unknown[];
    const segments = Array.isArray(data?.[0]) ? (data[0] as unknown[]) : [];
    const out = segments
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    if (!out) throw new Error('google translate gtx empty response');
    return out;
  }

  return async (text: string, from: LangCode | 'auto', to: LangCode): Promise<string> => {
    const clean = text.trim();
    if (!clean) return text;
    if (from !== 'auto' && from === to) return clean;
    // If `from === 'auto'` and text is already purely in target script (and not Latin-only for Indic),
    // we still allow Google Translate when script doesn't match target; skip only if already in target Indic script.
    if (from === 'auto' && to !== 'en' && hasTargetScript(clean, to) && !/[A-Za-z]/.test(clean)) {
      const otherIndic = (['hi', 'ta', 'kn'] as const).filter((l) => l !== to && (l !== 'hi' || to !== 'mr'));
      if (!otherIndic.some((l) => hasTargetScript(clean, l))) return clean;
    }

    const key = `${from}:${to}:${clean}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;

    let lastErr: unknown = null;

    // 1. Primary: Google Translate (Cloud v2 if key present, else keyless gtx endpoint)
    try {
      const out = opts.googleApiKey
        ? await googleCloudV2(clean, from, to, opts.googleApiKey)
        : await googleGtx(clean, from, to);
      cacheSet(key, out);
      return out;
    } catch (err) {
      lastErr = err;
    }

    // 2. Fallback: Sarvam (if configured and source lang is known)
    if (opts.sarvam && from !== 'auto') {
      try {
        const out = (await opts.sarvam.translate(clean, from, to)).trim();
        if (out) {
          cacheSet(key, out);
          return out;
        }
      } catch (err) {
        lastErr = err;
      }
    }

    // 3. Fallback: Claude (if configured and source lang is known)
    if (opts.claude && from !== 'auto') {
      try {
        const out = (await opts.claude.translate(clean, from, to)).trim();
        if (out) {
          cacheSet(key, out);
          return out;
        }
      } catch (err) {
        lastErr = err;
      }
    }

    throw lastErr instanceof Error ? lastErr : new Error('All translation providers failed');
  };
}
