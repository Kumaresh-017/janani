/**
 * Supported languages in Janani: Kannada, Tamil, Hindi, Marathi, and English.
 * - `locale`: BCP-47 locale code (e.g. `kn-IN`, `ta-IN`).
 * - `voice`: 'cloud' (ElevenLabs cloud TTS/STT voice + device TTS fallback).
 * - All 5 supported languages have reviewed health content, UI strings, and safety rules.
 */
export const LANG_CODES = ['kn', 'ta', 'hi', 'mr', 'en'] as const;
export type LangCode = (typeof LANG_CODES)[number];

/** Languages with reviewed health content, UI strings, and voice danger rules. */
export const REVIEWED_LANGS = ['kn', 'ta', 'hi', 'mr', 'en'] as const;
export type ReviewedLang = (typeof REVIEWED_LANGS)[number];

export type Script = 'Knda' | 'Taml' | 'Deva' | 'Latn';

export type LangMeta = {
  code: LangCode;
  native: string;
  english: string;
  /** BCP-47 locale tag (e.g. `ta-IN`) for speech recognition and TTS. */
  locale: string;
  /** BCP-47 tag for the phone's TTS (expo-speech) */
  deviceTts: string;
  voice: 'cloud' | 'device';
  script: Script;
  rtl: boolean;
  /** Health content language */
  contentFallback: ReviewedLang;
};

const L = (
  code: LangCode, native: string, english: string, locale: string, voice: LangMeta['voice'],
  script: Script, contentFallback: ReviewedLang, rtl = false,
): LangMeta => ({ code, native, english, locale, deviceTts: locale, voice, script, rtl, contentFallback });

export const LANGS: Record<LangCode, LangMeta> = {
  kn: L('kn', 'ಕನ್ನಡ', 'Kannada', 'kn-IN', 'cloud', 'Knda', 'kn'),
  ta: L('ta', 'தமிழ்', 'Tamil', 'ta-IN', 'cloud', 'Taml', 'ta'),
  hi: L('hi', 'हिन्दी', 'Hindi', 'hi-IN', 'cloud', 'Deva', 'hi'),
  mr: L('mr', 'मराठी', 'Marathi', 'mr-IN', 'cloud', 'Deva', 'mr'),
  en: L('en', 'English', 'English', 'en-IN', 'cloud', 'Latn', 'en'),
};

export function isLangCode(x: unknown): x is LangCode {
  return typeof x === 'string' && (LANG_CODES as readonly string[]).includes(x);
}

export function isReviewed(lang: LangCode): lang is ReviewedLang {
  return (REVIEWED_LANGS as readonly string[]).includes(lang);
}

/** Language whose health content and pre-generated audio she gets. */
export function contentLang(lang: LangCode): ReviewedLang {
  return lang;
}

/** ISO 3166-2:IN state codes used in the app. */
export const STATE_CODES = [
  'AN', 'AP', 'AR', 'AS', 'BR', 'CH', 'CG', 'DH', 'DL', 'GA', 'GJ', 'HR', 'HP', 'JK', 'JH', 'KA', 'KL',
  'LA', 'LD', 'MP', 'MH', 'MN', 'ML', 'MZ', 'NL', 'OD', 'PY', 'PB', 'RJ', 'SK', 'TN', 'TS', 'TR', 'UP', 'UK', 'WB',
] as const;
export type StateCode = (typeof STATE_CODES)[number];

/** States the demo covers with schemes and seed data. */
export const DEMO_STATES = ['KA', 'TN', 'MH', 'UP', 'BR'] as const satisfies readonly StateCode[];

const STATE_LANGS: Partial<Record<StateCode, LangCode[]>> = {
  KA: ['kn'],
  TN: ['ta'],
  PY: ['ta'],
  MH: ['mr'],
  GA: ['mr'],
  KL: ['ta', 'kn'],
  AP: ['kn', 'ta'],
  TS: ['kn', 'mr'],
  UP: ['hi'],
  BR: ['hi'],
  MP: ['hi'],
  RJ: ['hi'],
  DL: ['hi'],
  HR: ['hi'],
  HP: ['hi'],
  UK: ['hi'],
  CG: ['hi'],
  JH: ['hi'],
  CH: ['hi'],
  GJ: ['hi', 'mr'],
};

/**
 * Language tiles in order: the state's supported languages, then Hindi and English.
 * Without a known state, the phone's own language first (if supported).
 */
export function suggestedLangs(state: StateCode | null, phoneLang?: string | null): LangCode[] {
  const out: LangCode[] = [];
  const add = (l: LangCode) => { if (!out.includes(l)) out.push(l); };
  for (const l of (state && STATE_LANGS[state]) || []) add(l);
  const p = phoneLang?.toLowerCase().split(/[-_]/)[0];
  if (p && isLangCode(p)) add(p);
  add('hi');
  add('en');
  return out;
}

/**
 * Rough centre and size (radius in degrees) of each state, to order language tiles from a
 * location the phone already has. Distance is divided by size so small UTs don't swallow
 * their big neighbours.
 */
const STATE_CENTRES: Record<StateCode, [lat: number, lng: number, radius: number]> = {
  AN: [11.7, 92.7, 0.46], AP: [15.9, 79.7, 2.05], AR: [28.2, 94.7, 1.47], AS: [26.2, 92.9, 1.42], BR: [25.9, 85.6, 1.56], CH: [30.7, 76.8, 0.05],
  CG: [21.3, 81.9, 1.87], DH: [20.4, 73.0, 0.12], DL: [28.6, 77.2, 0.20], GA: [15.4, 74.0, 0.31], GJ: [22.6, 71.6, 2.25], HR: [29.1, 76.1, 1.07],
  HP: [31.9, 77.2, 1.20], JK: [33.6, 75.0, 1.20], JH: [23.6, 85.3, 1.44], KA: [15.0, 75.7, 2.23], KL: [10.4, 76.4, 1.00], LA: [34.3, 77.6, 1.24],
  LD: [10.6, 72.6, 0.03], MP: [23.5, 78.3, 2.82], MH: [19.4, 76.1, 2.82], MN: [24.7, 93.9, 0.76], ML: [25.5, 91.3, 0.76], MZ: [23.2, 92.8, 0.74],
  NL: [26.1, 94.5, 0.65], OD: [20.5, 84.4, 2.01], PY: [11.9, 79.8, 0.11], PB: [30.9, 75.4, 1.14], RJ: [26.6, 73.8, 2.97], SK: [27.6, 88.5, 0.43],
  TN: [11.0, 78.4, 1.83], TS: [17.9, 79.0, 1.70], TR: [23.7, 91.7, 0.52], UP: [27.0, 80.9, 2.49], UK: [30.1, 79.2, 1.18], WB: [23.0, 87.9, 1.51],
};

/** Close neighboring regional language for each state among the 5 supported languages. */
const NEARBY_REGIONAL: Partial<Record<StateCode, LangCode>> = {
  KA: 'ta',
  TN: 'kn',
  PY: 'kn',
  KL: 'kn',
  AP: 'ta',
  TS: 'mr',
  MH: 'kn',
  GA: 'kn',
  GJ: 'mr',
  MP: 'mr',
  CG: 'mr',
};

/**
 * Welcome language picker (all 5 supported languages ordered by location / phone locale):
 *  1. Primary regional language based on location (state) or phone locale
 *  2. English
 *  3. Hindi
 *  4. Close neighboring supported regional language
 *  5. Remaining supported languages
 */
export function welcomeLangs(state: StateCode | null, phoneLang?: string | null): LangCode[] {
  const out: LangCode[] = [];
  const add = (l: LangCode | null | undefined) => { if (l && !out.includes(l)) out.push(l); };

  const primary = (state && STATE_LANGS[state]?.[0]) || null;
  const p = phoneLang?.toLowerCase().split(/[-_]/)[0];
  add(primary ?? (p && isLangCode(p) ? p : null));
  add('en');
  add('hi');

  if (state) {
    add(NEARBY_REGIONAL[state]);
  }
  if (p && isLangCode(p)) add(p);
  for (const c of LANG_CODES) add(c);
  return out;
}

/** The state she is most likely in; null outside India. */
export function nearestState(lat: number, lng: number): StateCode | null {
  if (lat < 6 || lat > 37.5 || lng < 68 || lng > 98) return null;
  let best: StateCode | null = null;
  let bestD = Infinity;
  for (const code of STATE_CODES) {
    const [la, lo, r] = STATE_CENTRES[code];
    const d = ((la - lat) ** 2 + ((lo - lng) * Math.cos((lat * Math.PI) / 180)) ** 2) / r ** 2;
    if (d < bestD) { bestD = d; best = code; }
  }
  return best;
}
