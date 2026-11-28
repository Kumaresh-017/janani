import en from './en';
import gu from './gu';
import hi from './hi';
import mr from './mr';
import ta from './ta';

export type Language = 'en' | 'hi' | 'gu' | 'mr' | 'ta';
export type TranslationKey = keyof typeof en;

const LANGS: Record<Language, Record<string, string>> = { en, hi, gu, mr, ta };

export const LANG_META: Record<Language, { native: string; en: string; font: string; bcp47: string }> = {
  en: { native: 'English', en: 'English', font: 'Mukta', bcp47: 'en-IN' },
  hi: { native: 'हिन्दी', en: 'Hindi', font: "'Baloo 2'", bcp47: 'hi-IN' },
  gu: { native: 'ગુજરાતી', en: 'Gujarati', font: "'Noto Sans Gujarati'", bcp47: 'gu-IN' },
  mr: { native: 'मराठी', en: 'Marathi', font: 'Mukta', bcp47: 'mr-IN' },
  ta: { native: 'தமிழ்', en: 'Tamil', font: "'Noto Sans Tamil'", bcp47: 'ta-IN' },
};

export function t(key: TranslationKey, params?: Record<string, string | number>, lang: Language = 'en'): string {
  const dict = LANGS[lang];
  let str = dict[key] ?? LANGS.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      str = str.replaceAll(`{${k}}`, String(v));
    }
  }
  return str;
}

/** Returns the right font family for a language */
export function langFont(lang: Language): string {
  return LANG_META[lang].font;
}
