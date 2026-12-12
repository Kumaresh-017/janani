export type YesNo = 'yes' | 'no' | 'unclear';
export type PregnancyAnswer = { unit: 'month' | 'week'; value: number };

// JS `\b` only understands ASCII letters, so it never matches around Devanagari,
// Kannada or Tamil words. These boundaries treat any letter, combining mark or digit
// as part of a word, in every script.
const B = '(?<![\\p{L}\\p{M}\\p{N}])';
const E = '(?![\\p{L}\\p{M}\\p{N}])';
function words(list: readonly string[]): RegExp {
  return new RegExp(`${B}(?:${list.join('|')})${E}`, 'iu');
}

const YES = words([
  // English
  'yes', 'yeah', 'yep', 'yup', 'sure', 'correct', "that'?s right", 'ok', 'okay', 'alright', 'all right',
  // Hindi (Romanized + Devanagari)
  'haan', 'han', 'ha', 'haa', 'haanji', 'hanji', 'ji', 'ji haan', 'theek', 'thik', 'theek hai', 'thik hai', 'bilkul', 'sahi', 'sahi hai', 'accha', 'achha',
  'हाँ', 'हां', 'हा', 'जी', 'सही', 'ठीक', 'बिल्कुल', 'अच्छा', 'ओके',
  // Marathi (Romanized + Devanagari)
  'ho', 'hoy', 'aho', 'bara', 'bare', 'barobar', 'chalel', 'chale',
  'होय', 'हो', 'हाे', 'बरं', 'बरोबर', 'चालेल', 'नक्की',
  // Tamil (Romanized + Tamil script)
  'aam', 'aama', 'aamaa', 'aamam', 'aamaam', 'aamanga', 'sari', 'seri', 'saringa', 'seringa', 'okga',
  'ஆம்', 'ஆமா', 'ஆமாம்', 'ஆமாங்க', 'சரி', 'சரிங்க', 'ஓகே', 'சரிதான்',
  // Kannada (Romanized + Kannada script)
  'haudu', 'howdu', 'houdu', 'haudri', 'aythu', 'aaythu', 'sariyagi', 'ide',
  'ಹೌದು', 'ಸರಿ', 'ಹೂಂ', 'ಹೌದ್ರಿ', 'ಆಯ್ತು', 'ಓಕೆ', 'ಸರಿಯಾಗಿದೆ',
]);
const NO = words([
  // English
  'no', 'nope', 'nah', 'not', 'wrong', 'incorrect', 'change', 'modify',
  // Hindi (Romanized + Devanagari)
  'nahi', 'nahin', 'na', 'galat', 'mat',
  'नहीं', 'नही', 'ना', 'गलत', 'मत',
  // Marathi (Romanized + Devanagari)
  'nako', 'naahi', 'chuk', 'chukicha',
  'नाही', 'नको', 'चूक',
  // Tamil (Romanized + Tamil script)
  'illa', 'illai', 'illanga', 'vendam', 'vena', 'venam', 'thappu', 'thavaru',
  'இல்ல', 'இல்லை', 'இல்லங்க', 'வேண்டாம்', 'வேணாம்', 'தப்பு', 'தவறு',
  // Kannada (Romanized + Kannada script)
  'illa', 'beda', 'byada', 'tappu', 'thappu',
  'ಇಲ್ಲ', 'ಬೇಡ', 'ತಪ್ಪು',
]);
const DONT_KNOW = words([
  "don'?t know", 'do not know', 'not sure', 'no idea', 'pata nahi', 'pata nahin', 'maahit nahi', 'theriyadhu', 'theriyala', 'gottilla',
  'पता नहीं', 'पता नही', 'मालूम नहीं', 'माहित नाही', 'ಗೊತ್ತಿಲ್ಲ', 'ತಿಳಿದಿಲ್ಲ', 'தெரியவில்லை', 'தெரியாது',
]);

const ORDINALS: Record<string, number> = {
  // English cardinals 1–42
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  'twenty one': 21, 'twenty two': 22, 'twenty three': 23, 'twenty four': 24, 'twenty five': 25,
  'twenty six': 26, 'twenty seven': 27, 'twenty eight': 28, 'twenty nine': 29,
  thirty: 30, 'thirty one': 31, 'thirty two': 32, 'thirty three': 33, 'thirty four': 34,
  'thirty five': 35, 'thirty six': 36, 'thirty seven': 37, 'thirty eight': 38, 'thirty nine': 39,
  forty: 40, 'forty one': 41, 'forty two': 42,
  // English ordinals 1–20
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15,
  sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20,
  // Hindi cardinals + ordinals 1–42
  एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, पांच: 5,
  छह: 6, सात: 7, आठ: 8, नौ: 9, दस: 10,
  ग्यारह: 11, बारह: 12, तेरह: 13, चौदह: 14, पंद्रह: 15,
  सोलह: 16, सत्रह: 17, अठारह: 18, उन्नीस: 19, बीस: 20,
  इक्कीस: 21, बाईस: 22, तेईस: 23, चौबीस: 24, पच्चीस: 25,
  छब्बीस: 26, सत्ताईस: 27, अट्ठाईस: 28, उनतीस: 29, तीस: 30,
  इकतीस: 31, बत्तीस: 32, तैंतीस: 33, चौंतीस: 34, पैंतीस: 35,
  छत्तीस: 36, सैंतीस: 37, अड़तीस: 38, उनतालीस: 39, चालीस: 40,
  इकतालीस: 41, बयालीस: 42,
  पहला: 1, पहले: 1, दूसरा: 2, दूसरे: 2, तीसरा: 3, तीसरे: 3, चौथा: 4, चौथे: 4, पाँचवाँ: 5, पांचवां: 5, पाँचवें: 5,
  छठा: 6, छठे: 6, सातवाँ: 7, सातवां: 7, सातवें: 7, आठवाँ: 8, आठवां: 8, आठवें: 8, नौवाँ: 9, नौवां: 9, नौवें: 9,
  // Marathi cardinals + ordinals
  दोन: 2, पाच: 5, सहा: 6, नऊ: 9, दहा: 10,
  अकरा: 11, बारा: 12, तेरा: 13, चौदा: 14, पंधरा: 15, सोळा: 16, सतरा: 17, अठरा: 18, एकोणीस: 19, वीस: 20,
  पहिला: 1, दुसरा: 2, तिसरा: 3, पाचवा: 5, सहावा: 6, सातवा: 7, आठवा: 8, नववा: 9,
  // Kannada cardinals + ordinals 1–20
  ಒಂದು: 1, ಎರಡು: 2, ಮೂರು: 3, ನಾಲ್ಕು: 4, ಐದು: 5, ಆರು: 6, ಏಳು: 7, ಎಂಟು: 8, ಒಂಬತ್ತು: 9, ಹತ್ತು: 10,
  ಹನ್ನೊಂದು: 11, ಹನ್ನೆರಡು: 12, ಹದಿಮೂರು: 13, ಹದಿನಾಲ್ಕು: 14, ಹದಿನೈದು: 15,
  ಹದಿನಾರು: 16, ಹದಿನೇಳು: 17, ಹದಿನೆಂಟು: 18, ಹತ್ತೊಂಬತ್ತು: 19, ಇಪ್ಪತ್ತು: 20,
  ಮೊದಲ: 1, ಮೊದಲನೇ: 1, ಎರಡನೇ: 2, ಮೂರನೇ: 3, ನಾಲ್ಕನೇ: 4, ಐದನೇ: 5,
  ಆರನೇ: 6, ಏಳನೇ: 7, ಎಂಟನೇ: 8, ಒಂಬತ್ತನೇ: 9, ಹತ್ತನೇ: 10,
  // Tamil cardinals + colloquial spoken + ordinals (Tamil script + Romanized)
  ஒன்று: 1, ஒன்னு: 1, ஒண்ணு: 1, இரண்டு: 2, ரெண்டு: 2, மூன்று: 3, மூணு: 3, மூனு: 3, நான்கு: 4, நாலு: 4,
  ஐந்து: 5, அஞ்சு: 5, அஞ்சி: 5, ஆறு: 6, ஏழு: 7, எட்டு: 8, ஒன்பது: 9, ஒம்பது: 9, பத்து: 10,
  பதினொன்று: 11, பன்னிரண்டு: 12, பதின்மூன்று: 13, பதினான்கு: 14, பதினைந்து: 15,
  பதினாறு: 16, பதினேழு: 17, பதினெட்டு: 18, பத்தொன்பது: 19, இருபது: 20,
  முதல்: 1, முதலாவது: 1, இரண்டாம்: 2, இரண்டாவது: 2, ரெண்டாவது: 2, மூன்றாம்: 3, மூன்றாவது: 3, மூணாவது: 3,
  நான்காம்: 4, நான்காவது: 4, நாலாவது: 4, ஐந்தாம்: 5, ஐந்தாவது: 5, அஞ்சாவது: 5,
  ஆறாம்: 6, ஆறாவது: 6, ஏழாம்: 7, ஏழாவது: 7, எட்டாம்: 8, எட்டாவது: 8, ஒன்பதாம்: 9, ஒன்பதாவது: 9, ஒம்பதாவது: 9, பத்தாம்: 10,
  onnu: 1, ondru: 1, mudhal: 1, rendu: 2, irandu: 2, rendavadhu: 2, moonu: 3, moondru: 3, moonavadhu: 3,
  naalu: 4, nalu: 4, naangu: 4, naalavadhu: 4, anju: 5, anji: 5, aindhu: 5, anjavadhu: 5,
  aaru: 6, aru: 6, aaravadhu: 6, ezhu: 7, elu: 7, yezhu: 7, ezhavadhu: 7, ettu: 8, yettu: 8, ettavadhu: 8,
  ombathu: 9, onbathu: 9, onpathu: 9, ombathavadhu: 9,
  // Kannada Romanized 1–9
  ondu: 1, modalane: 1, eradu: 2, yeradu: 2, eradane: 2, mooru: 3, muru: 3, moorane: 3,
  naalku: 4, nalku: 4, naalkane: 4, aidu: 5, aydu: 5, aidane: 5, aarane: 6, elane: 7, entu: 8, yentu: 8, entane: 8, ombattu: 9, ombattane: 9,
  // Hindi & Marathi Romanized 1–9
  ek: 1, pehla: 1, pahila: 1, do: 2, don: 2, doosra: 2, dusra: 2, teen: 3, tin: 3, teesra: 3, tisra: 3,
  char: 4, chaar: 4, chautha: 4, paanch: 5, panch: 5, paach: 5, pach: 5, paanchva: 5, pachva: 5,
  chhe: 6, che: 6, saha: 6, chhatha: 6, sahava: 6, saat: 7, sat: 7, saatva: 7, satva: 7,
  aath: 8, ath: 8, aathva: 8, athva: 8, nau: 9, nav: 9, nauva: 9, navva: 9,
};

const WEEK_WORDS = ['weeks?', 'wks?', 'सप्ताह', 'हफ्ते', 'हफ़्ते', 'हफ्ता', 'हफ़्ता', 'आठवडे', 'आठवडा', 'ವಾರ', 'ವಾರಗಳು', 'வாரம்', 'வாரங்கள்'];
const MONTH_WORDS = ['months?', 'mahina', 'mahine', 'महीना', 'महीने', 'माह', 'मास', 'महिना', 'महिने', 'ತಿಂಗಳು', 'ತಿಂಗಳ', 'மாதம்', 'மாசம்'];
const NUM_THEN = (unitWords: string[]) => new RegExp(`(\\d{1,2})\\s*(?:st|nd|rd|th|वां|वाँ|वें|वा|ನೇ|வது)?\\s*(?:${unitWords.join('|')})${E}`, 'iu');
const UNIT_THEN = (unitWords: string[]) => new RegExp(`${B}(?:${unitWords.join('|')})\\s*(\\d{1,2})${E}`, 'iu');

export function parseYesNo(text: string): YesNo {
  if (NO.test(text)) return 'no';
  if (YES.test(text)) return 'yes';
  return 'unclear';
}

export function isDontKnow(text: string): boolean {
  if (DONT_KNOW.test(text)) return true;
  if (/^no$/iu.test(text.trim())) return true;
  return false;
}

export function parseName(text: string): string | null {
  const clean = text
    .replace(/^(my name is|my name's|i am|i'm|this is|mera naam|mera naam hai|naam|nanna hesaru|ನನ್ನ ಹೆಸರು|என் பெயர்|माझे नाव|मेरा नाम)\s+/iu, '')
    .replace(/\s+(hai|है|आहे|ಇದೆ)$/iu, '')
    .replace(/[.,!?।]+$/u, '')
    .trim();
  if (!clean || clean.length < 2) return null;
  // A name must be letters (any script), spaces, dots or hyphens; no digits.
  if (!/^[\p{L}\p{M}][\p{L}\p{M}\s.'-]*$/u.test(clean)) return null;
  if ((clean.match(/\p{L}/gu) ?? []).length < 2) return null;
  return clean.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ').slice(0, 40);
}

function inRange(a: PregnancyAnswer): PregnancyAnswer | null {
  if (a.unit === 'week') return a.value >= 4 && a.value <= 42 ? a : null;
  return a.value >= 1 && a.value <= 9 ? a : null;
}

/**
 * Weeks of pregnancy only (onboarding always records weeks): "28", "28 weeks", "week 28", "28 सप्ताह".
 * Answers in months are rejected so she is asked again for the week. Valid range 4–42.
 */
export function parseWeeks(text: string): number | null {
  if (new RegExp(`${B}(?:${MONTH_WORDS.join('|')})${E}`, 'iu').test(text)) return null;
  const m = text.match(NUM_THEN(WEEK_WORDS)) ?? text.match(UNIT_THEN(WEEK_WORDS)) ?? text.trim().match(/^(\d{1,2})(?:st|nd|rd|th)?$/iu);
  if (m) {
    const v = parseInt(m[1], 10);
    return v >= 4 && v <= 42 ? v : null;
  }
  // Word numbers and ordinals: "five", "fifth week", "पाँचवाँ सप्ताह", etc.
  // Try longest match first so "twenty eight" beats "twenty"
  const sorted = Object.entries(ORDINALS).sort((a, b) => b[0].length - a[0].length);
  for (const [word, num] of sorted) {
    if (new RegExp(`${B}${word}${E}`, 'iu').test(text)) {
      return num >= 1 && num <= 42 ? num : null;
    }
  }
  return null;
}

export function parsePregnancy(text: string): PregnancyAnswer | null {
  const wm = text.match(NUM_THEN(WEEK_WORDS)) ?? text.match(UNIT_THEN(WEEK_WORDS));
  if (wm) return inRange({ unit: 'week', value: parseInt(wm[1], 10) });
  const mm = text.match(NUM_THEN(MONTH_WORDS)) ?? text.match(UNIT_THEN(MONTH_WORDS));
  if (mm) return inRange({ unit: 'month', value: parseInt(mm[1], 10) });
  const isWeek = new RegExp(`${B}(?:${WEEK_WORDS.join('|')})${E}`, 'iu').test(text);
  for (const [word, num] of Object.entries(ORDINALS)) {
    if (new RegExp(`${B}${word}${E}`, 'iu').test(text)) return inRange({ unit: isWeek ? 'week' : 'month', value: num });
  }
  // A bare number: 1–9 is a month (how most mothers count), 10–42 is weeks.
  const bare = text.trim().match(/^(\d{1,2})$/);
  if (bare) {
    const v = parseInt(bare[1], 10);
    return inRange(v <= 9 ? { unit: 'month', value: v } : { unit: 'week', value: v });
  }
  return null;
}

export function weeksPregnant(a: PregnancyAnswer): number {
  // Middle of the given month: month 7 ≈ week 28 (4.33 weeks a month, counted from the last period).
  return a.unit === 'week' ? a.value : Math.round((a.value - 0.5) * 4.33);
}

export function weeksLeft(weeks: number): number {
  return Math.max(0, 40 - weeks);
}

export function cleanAnswer(text: string): string | null {
  const c = text.trim().replace(/\s+/g, ' ');
  if (!c || c.length < 2) return null;
  const capped = c.charAt(0).toUpperCase() + c.slice(1);
  return capped.slice(0, 80);
}

/** Pregnancy month (1–10) from weeks, as mothers count it. */
export function monthFromWeeks(weeks: number): number {
  return Math.min(10, Math.max(1, Math.ceil(weeks / 4.33)));
}

/**
 * Months pregnant, as she answers the month tiles or says it ("7", "seventh month", "सातवाँ महीना").
 * Answers given in weeks are converted. Valid range 1–9 (a "10th month" answer becomes 9).
 */
export function parseMonths(text: string): number | null {
  // Normalize Devanagari (०-९) and Kannada (೦-೯) numerals to ASCII digits.
  const norm = text
    .replace(/[\u0966-\u096F]/g, (c) => String(c.charCodeAt(0) - 0x0966))
    .replace(/[\u0CE6-\u0CEF]/g, (c) => String(c.charCodeAt(0) - 0x0CE6));
  // "10" said to the months question means the 10th (last) month, not week 10
  if (/^\s*10\s*$/u.test(norm)) return 9;
  const a = parsePregnancy(norm);
  if (a) return a.unit === 'month' ? a.value : Math.min(9, monthFromWeeks(a.value));
  // Fallback: a single digit 1-9 with any regional/English suffix (e.g. "3rd", "3வது", "3ನೇ", "3 மாசம்")
  const m = norm.match(/(?<!\d)([1-9])(?!\d)/);
  if (m) return parseInt(m[1]!, 10);
  return null;
}

const PHONE_RE = /(?:\+?91[\s.-]?)?(?<!\d)(\d(?:[\s.-]?\d){9})(?!\d)/g;
const NUM_WORD_EN = '(?:\\d{1,2}(?:st|nd|rd|th)?|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)';

/**
 * Deterministic multi-field extractor for spoken onboarding & ASHA transcripts
 * (e.g. "My name is Janani, I am 5 months pregnant", "Pretty and three months pregnant",
 * "Saraswathi, 4 months, 9876543210"). Used as a server fallback when LLM extraction is
 * unavailable and on-device when offline.
 */
export function extractOnboardingDetails(transcript: string): { name: string | null; months: number | null; phone: string | null } {
  const raw = transcript.trim();
  if (!raw) return { name: null, months: null, phone: null };

  // 1. Phone (10 digits, preferring Indian mobiles starting with 6-9).
  const phones = [...raw.matchAll(PHONE_RE)]
    .map((m) => m[1]!.replace(/\D/g, ''))
    .filter((d) => d.length === 10);
  const phone = phones.find((d) => /^[6-9]/.test(d)) ?? phones[0] ?? null;

  const withoutPhone = raw.replace(PHONE_RE, ' ');

  // 2. Months pregnant.
  const months = parseMonths(withoutPhone);

  // 3. Name: strip pregnancy/month phrases, filler words, and trailing clauses.
  const stripPregnancy = (s: string) => s
    // Remove clauses like "and I am 5 months pregnant", "I'm 3 months", "and three months pregnant"
    .replace(new RegExp(`(?:^|[,;.|\\s]+)(?:and\\s+)?(?:i\\s+am|i'm|im|she\\s+is|she's)\\s+(?:currently\\s+|now\\s+)?${NUM_WORD_EN}\\b.*$`, 'iu'), ' ')
    .replace(new RegExp(`\\b(?:and\\s+)?(?:currently\\s+|now\\s+)?${NUM_WORD_EN}\\s*(?:months?|mos?|weeks?|wks?)(?:\\s+(?:of\\s+)?(?:pregnant|pregnancy))?\\b`, 'giu'), ' ')
    // Remove regional pregnancy/month phrases (Hindi, Tamil, Marathi, Kannada)
    .replace(/(?:और\s+मैं|और|மற்றும்|ಮತ್ತು\s+ನಾನು|ಮತ್ತು)?\s*(?:[\d]+\s*(?:ನೇ\s*)?)?(?:की\s+)?(?:गर्भवती|महीन[ेा]|माह|सप्ताह|हफ्त[ेा]|கர்ப்பம்|கர்ப்பிணி|மாதம்|மாத|गरोदर|महिने|महिना|ಗರ್ಭಿಣಿ|ತಿಂಗಳು|ತಿಂಗಳ|ವಾರ|ವಾರಗಳು)(?:\s*(?:हूँ|हूं|है|आहे|ஆகிறேன்|ಇದ್ದೇನೆ))?/giu, ' ')
    // Remove standalone filler/label words
    .replace(/\b(?:pregnant|pregnancy|months?|weeks?|phone|mobile|number|hello|hi|namaste|namaskara|vanakkam|please|currently|now)\b/giu, ' ')
    // Strip leading greetings / intro phrases
    .replace(/^(?:[,;.\s]*)(?:my name is|my name's|name is|this is|call me|i am|i'm|im|mera naam hai|mera naam|naam|nanna hesaru|ನನ್ನ ಹೆಸರು|ನಾನು|என் பெயர்|माझे नाव|मेरा नाम)\s+/iu, '')
    // Strip trailing connectors/verbs
    .replace(/(?:[,;.\s]+)(?:and|aur|और|மற்றும்|ಮತ್ತು|i am|i'm|im|is|hai|है|हूँ|हूं|आहे|ಇದ್ದೇನೆ)+$/iu, '')
    .replace(/^(?:and|aur|और|மற்றும்|ಮತ್ತು)\s+/iu, '')
    .replace(/\d+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // First try splitting by punctuation so "My name is Janani, I am 5 months pregnant" isolates the name clause cleanly.
  let name: string | null = null;
  for (const part of withoutPhone.split(/[,;.\n|]+/)) {
    const cleaned = stripPregnancy(part);
    if (!cleaned) continue;
    // Skip segments that are just an ordinal/number word (e.g. "three")
    if (cleaned.toLowerCase() in ORDINALS) continue;
    const candidate = parseName(cleaned);
    if (candidate) { name = candidate; break; }
  }
  if (!name) {
    const cleaned = stripPregnancy(withoutPhone);
    if (cleaned && !(cleaned.toLowerCase() in ORDINALS)) {
      name = parseName(cleaned);
    }
  }

  return { name, months, phone };
}

import type { LangCode } from '../langs';
import type { IsoDate } from '../dates';
import { diffDays, lmpFromMonthAnswer } from '../dates';

const LANG_PATTERNS: [LangCode, RegExp][] = [
  ['ta', /(?:tamil|தமிழ்|thamizh|தமிழ)/iu],
  ['kn', /(?:kannada|ಕನ್ನಡ|kannad)/iu],
  ['hi', /(?:hindi|हिंदी|हिन्दी)/iu],
  ['mr', /(?:marathi|मराठी)/iu],
  ['en', /(?:english|இங்கிலீஷ்|ಇಂಗ್ಲಿಷ್|अंग्रेजी|अंग्रेज़ी|इंग्रजी)/iu],
];

/** Match a spoken language name in English or native script. */
export function matchLanguage(text: string): LangCode | null {
  const t = text.trim();
  if (!t) return null;
  for (const [code, re] of LANG_PATTERNS) {
    if (re.test(t)) return code;
  }
  return null;
}

const CONSENT_WHY = /(?:why|what for|purpose|இது எதுக்கு|எதுக்கு|ಇದು ಯಾಕೆ|ಯಾಕೆ|हे कशासाठी|कशासाठी|ये किसलिए|किसलिए|क्यों)/iu;
const CONSENT_LATER = /(?:not now|later|afterwards|இப்போ இல்ல|அப்புறம்|ಈಗ ಬೇಡ|ಆಮೇಲೆ|आता नको|नंतर|अभी नहीं|बाद में)/iu;

/** Parse Step 2/3 consent response: yes/okay, later/not now, or why is this needed. */
export function parseConsentReply(text: string): 'yes' | 'later' | 'why' | null {
  const t = text.trim();
  if (!t) return null;
  if (CONSENT_WHY.test(t)) return 'why';
  if (CONSENT_LATER.test(t)) return 'later';
  const yn = parseYesNo(t);
  if (yn === 'yes') return 'yes';
  if (yn === 'no') return 'later';
  return null;
}

const NO_OWN_PHONE = /(?:no phone|don'?t have a phone|no mobile|என்கிட்ட போன் இல்ல|போன் இல்ல|ನನ್ನ ಹತ್ತಿರ ಫೋನ್ ಇಲ್ಲ|ಫೋನ್ ಇಲ್ಲ|माझ्याकडे फोन नाही|फोन नाही|मेरे पास फ़ोन नहीं|फ़ोन नहीं|फोन नहीं)/iu;

/** Detect when she says she doesn't have a phone of her own. */
export function isNoOwnPhone(text: string): boolean {
  return NO_OWN_PHONE.test(text);
}

const DIGIT_WORDS: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  शून्य: '0', ज़ीरो: '0', जीरो: '0', एक: '1', दो: '2', तीन: '3', चार: '4', पाँच: '5', पांच: '5', छह: '6', छः: '6', सात: '7', आठ: '8', नौ: '9',
  दोन: '2', पाच: '5', सहा: '6', नऊ: '9',
  ಸೊನ್ನೆ: '0', ಒಂದು: '1', ಎರಡು: '2', ಮೂರು: '3', ನಾಲ್ಕು: '4', ಐದು: '5', ಆರು: '6', ಏಳು: '7', ಎಂಟು: '8', ಒಂಬತ್ತು: '9',
  பூஜ்ஜியம்: '0', சைபர்: '0', ஒன்று: '1', ஒன்னு: '1', இரண்டு: '2', ரெண்டு: '2', மூன்று: '3', மூணு: '3', நான்கு: '4', நாலு: '4',
  ஐந்து: '5', அஞ்சு: '5', ஆறு: '6', ஏழு: '7', எட்டு: '8', ஒன்பது: '9', ஒம்பது: '9',
};

/** Convert spoken digit words and native-script numerals (Devanagari/Kannada/Tamil) into ASCII digits. */
export function spokenToDigits(text: string): string {
  // Normalize Devanagari (०-९) and Kannada (೦-೯) numerals to ASCII 0-9.
  const normalized = text
    .replace(/[\u0966-\u096F]/g, (c) => String(c.charCodeAt(0) - 0x0966))
    .replace(/[\u0CE6-\u0CEF]/g, (c) => String(c.charCodeAt(0) - 0x0CE6));
  const tokens = normalized.toLowerCase().split(/[\s,.-]+/).filter(Boolean);
  let out = '';
  for (const tok of tokens) {
    if (/^\d+$/.test(tok)) out += tok;
    else if (tok in DIGIT_WORDS) out += DIGIT_WORDS[tok];
    else {
      const d = tok.replace(/\D/g, '');
      if (d) out += d;
    }
  }
  return out;
}

/** Format a 10-digit phone number in pairs for spoken readback: "98, 76, 54, 32, 10". */
export function phoneInPairs(digits: string): string {
  const clean = digits.replace(/\D/g, '').slice(-10);
  const pairs: string[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    pairs.push(clean.slice(i, i + 2).split('').join(' '));
  }
  return pairs.join(', ');
}

/** Compute approximate pregnancy month (1–9) from the calendar month (1–12) of her last period. */
export function approxMonthFromLmpMonth(lmpMonth: number, today: IsoDate): number {
  const lmp = lmpFromMonthAnswer(lmpMonth, 'middle', today);
  const days = Math.max(0, diffDays(today, lmp));
  const month = Math.max(1, Math.min(9, Math.round(days / 30.4) + 1));
  return month;
}
