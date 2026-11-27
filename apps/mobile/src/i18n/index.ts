import { getLocales } from 'expo-localization';

import as from './as.json';
import en from './en.json';
import hi from './hi.json';
import ta from './ta.json';

/** Languages with full or partial native translations. */
export type Language = 'ta' | 'as' | 'hi' | 'en';

/**
 * Additional display language codes shown in the picker but backed by English strings.
 * These let us store the user's preference for future TTS/STT support.
 */
export type DisplayLanguage = Language | 'te' | 'ml' | 'bn' | 'kn' | 'mr' | 'gu' | 'or' | 'other';

export type TranslationKey = keyof typeof en;
type Translations = Partial<Record<TranslationKey, string>>;

export const LANGUAGES: readonly Language[] = ['ta', 'as', 'hi', 'en'];
export const DEFAULT_LANGUAGE: Language = 'as';

const translations: Record<Language, Translations> = { ta, as, hi, en };

export function isLanguage(value: string | null | undefined): value is Language {
  return value != null && (LANGUAGES as readonly string[]).includes(value);
}

/** The device language if we support it, otherwise Assamese (the demo language). */
export function getDeviceLanguage(): Language {
  const code = getLocales()[0]?.languageCode;
  return isLanguage(code) ? code : DEFAULT_LANGUAGE;
}

let currentLanguage: Language = getDeviceLanguage();

export function setLanguage(language: Language): void {
  currentLanguage = language;
}

export function getLanguage(): Language {
  return currentLanguage;
}

/**
 * Maps a DisplayLanguage to the best supported Language for rendering.
 * Display-only codes (te, ml, bn…) fall back to English.
 */
export function resolveLanguage(lang: DisplayLanguage): Language {
  return isLanguage(lang) ? lang : 'en';
}

/**
 * Look up a user-facing string. Falls back to English when a key is missing in the
 * chosen language. `{name}` placeholders are replaced from `params`.
 */
export function t(
  key: TranslationKey,
  params?: Record<string, string | number>,
  language: Language = currentLanguage,
): string {
  const template = translations[language][key] ?? en[key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
