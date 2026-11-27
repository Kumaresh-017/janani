import type { DisplayLanguage, Language } from '@/i18n';

/** Maps Indian state/region names to the primary supported language. */
const STATE_LANGUAGE: Record<string, Language> = {
  'Tamil Nadu': 'ta',
  Puducherry: 'ta',
  Assam: 'as',
  'Arunachal Pradesh': 'as',
  Nagaland: 'as',
  Manipur: 'as',
  Meghalaya: 'as',
  Mizoram: 'as',
  Tripura: 'as',
  Sikkim: 'as',
  'Uttar Pradesh': 'hi',
  Bihar: 'hi',
  Jharkhand: 'hi',
  'Madhya Pradesh': 'hi',
  Rajasthan: 'hi',
  Haryana: 'hi',
  Delhi: 'hi',
  'Himachal Pradesh': 'hi',
  Uttarakhand: 'hi',
  Chhattisgarh: 'hi',
};

/**
 * Returns the nearby regional language codes for a detected state.
 * These appear in the picker after the primary regional language.
 */
const STATE_NEARBY: Record<string, DisplayLanguage[]> = {
  'Tamil Nadu': ['te', 'ml', 'kn'],
  Puducherry: ['te', 'ml'],
  Assam: ['bn', 'or'],
  'West Bengal': ['or', 'hi'],
  Manipur: ['bn', 'as'],
  Tripura: ['bn', 'as'],
  Kerala: ['ta', 'kn'],
  Karnataka: ['te', 'ml', 'ta'],
  'Andhra Pradesh': ['kn', 'ta', 'or'],
  Telangana: ['kn', 'ta', 'mr'],
  Maharashtra: ['gu', 'kn', 'te'],
  Gujarat: ['mr', 'hi'],
  'West Bengal default': ['or'],
};

export function languageFromRegion(region: string | null | undefined): Language | null {
  if (!region) return null;
  return STATE_LANGUAGE[region] ?? null;
}

/** Returns 1 nearby language for the detected region (shown in picker). */
export function nearbyLanguagesForRegion(region: string | null | undefined): DisplayLanguage[] {
  if (!region) return [];
  return STATE_NEARBY[region] ?? [];
}
