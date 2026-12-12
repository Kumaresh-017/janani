import type { LangCode, ReviewedLang } from '../langs';
import en from './en';
import hi from './hi';
import kn from './kn';
import mr from './mr';
import ta from './ta';

/** Supported languages with reviewed UI strings: English, Hindi, Kannada, Marathi, and Tamil. */
export type Language = ReviewedLang;
export type TranslationKey = keyof typeof en;
export type Dict = Partial<Record<TranslationKey, string>>;

const REVIEWED: Record<ReviewedLang, Dict> = { en, hi, kn, mr, ta };

export function hasString(key: string): key is TranslationKey {
  return key in en;
}

/** Translate with {param} substitution. Falls back: her language → English → key. */
export function t(key: TranslationKey, params?: Record<string, string | number>, lang: LangCode = 'en'): string {
  const own = REVIEWED[lang];
  let str = own?.[key] ?? REVIEWED.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) str = str.split(`{${k}}`).join(String(v));
  }
  return str;
}

export const STRINGS = REVIEWED;
