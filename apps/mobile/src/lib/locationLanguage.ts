import type { Language } from '@/i18n';

/**
 * Maps Indian state/region names (as returned by expo-location reverse geocode) to
 * the app's supported languages. Defaults to Assamese (the demo language).
 */
const STATE_LANGUAGE: Record<string, Language> = {
  // Tamil-speaking states
  'Tamil Nadu': 'ta',
  Puducherry: 'ta',

  // Assamese-speaking states
  Assam: 'as',
  'Arunachal Pradesh': 'as',
  Nagaland: 'as',
  Manipur: 'as',
  Meghalaya: 'as',
  Mizoram: 'as',
  Tripura: 'as',
  Sikkim: 'as',

  // Hindi belt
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

/** Returns the best supported language for a region string from reverse geocode, or null. */
export function languageFromRegion(region: string | null | undefined): Language | null {
  if (!region) return null;
  return STATE_LANGUAGE[region] ?? null;
}
