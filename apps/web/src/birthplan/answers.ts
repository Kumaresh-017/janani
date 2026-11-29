export type YesNo = 'yes' | 'no' | 'unclear';
export type PregnancyAnswer = { unit: 'month' | 'week'; value: number };

// JS `\b` only understands ASCII letters, so it never matches around Devanagari,
// Gujarati or Tamil words. These boundaries treat any letter, combining mark or digit
// as part of a word, in every script.
const B = '(?<![\\p{L}\\p{M}\\p{N}])';
const E = '(?![\\p{L}\\p{M}\\p{N}])';
function words(list: readonly string[]): RegExp {
  return new RegExp(`${B}(?:${list.join('|')})${E}`, 'iu');
}

const YES = words([
  'yes', 'yeah', 'yep', 'yup', 'correct', "that'?s right", 'ok', 'okay',
  'haan', 'han', 'ha', 'haa', 'haanji', 'ji haan', 'aho', 'ho', 'hoy', 'aam', 'aama', 'aamaa', 'aamam',
  'हाँ', 'हां', 'हा', 'जी', 'सही', 'होय', 'हो', 'हाे',
  'હા', 'હાં', 'બરાબર',
  'ஆம்', 'ஆமாம்', 'சரி',
]);
const NO = words([
  'no', 'nope', 'nah', 'not', 'wrong', 'nahi', 'nahin', 'nako', 'naahi', 'illa', 'illai', 'na',
  'नहीं', 'नही', 'ना', 'नाही', 'नको', 'गलत',
  'ના', 'નહીં', 'નથી', 'ખોટું',
  'இல்லை', 'வேண்டாம்', 'தவறு',
]);
const DONT_KNOW = words([
  "don'?t know", 'do not know', 'not sure', 'no idea', 'pata nahi', 'pata nahin', 'maahit nahi', 'theriyadhu', 'theriyala',
  'पता नहीं', 'पता नही', 'मालूम नहीं', 'माहित नाही', 'ખબર નથી', 'தெரியவில்லை', 'தெரியாது',
]);

const ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9,
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9,
  पहला: 1, पहले: 1, दूसरा: 2, दूसरे: 2, तीसरा: 3, तीसरे: 3, चौथा: 4, चौथे: 4, पाँचवाँ: 5, पांचवां: 5, पाँचवें: 5,
  छठा: 6, छठे: 6, सातवाँ: 7, सातवां: 7, सातवें: 7, आठवाँ: 8, आठवां: 8, आठवें: 8, नौवाँ: 9, नौवां: 9, नौवें: 9,
  पहिला: 1, दुसरा: 2, तिसरा: 3, पाचवा: 5, सहावा: 6, सातवा: 7, आठवा: 8, नववा: 9,
  પહેલો: 1, બીજો: 2, ત્રીજો: 3, ચોથો: 4, પાંચમો: 5, છઠ્ઠો: 6, સાતમો: 7, આઠમો: 8, નવમો: 9,
  முதல்: 1, இரண்டாம்: 2, மூன்றாம்: 3, நான்காம்: 4, ஐந்தாம்: 5,
  ஆறாம்: 6, ஏழாம்: 7, எட்டாம்: 8, ஒன்பதாம்: 9,
};

const WEEK_WORDS = ['weeks?', 'wks?', 'सप्ताह', 'हफ्ते', 'हफ़्ते', 'हफ्ता', 'हफ़्ता', 'आठवडे', 'आठवडा', 'અઠવાડિયા', 'અઠવાડિયું', 'வாரம்', 'வாரங்கள்'];
const MONTH_WORDS = ['months?', 'mahina', 'mahine', 'महीना', 'महीने', 'माह', 'मास', 'महिना', 'महिने', 'મહિનો', 'મહિના', 'મહિને', 'மாதம்', 'மாசம்'];
const NUM_THEN = (unitWords: string[]) => new RegExp(`(\\d{1,2})\\s*(?:st|nd|rd|th|वां|वाँ|वें|वा|મો|வது)?\\s*(?:${unitWords.join('|')})${E}`, 'iu');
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
    .replace(/^(my name is|my name's|i am|i'm|this is|mera naam|mera naam hai|naam|என் பெயர்|माझे नाव|मेरा नाम|मारू नाम|મારું નામ)\s+/iu, '')
    .replace(/\s+(hai|है|आहे|છે)$/iu, '')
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
  if (!m) return null;
  const v = parseInt(m[1], 10);
  return v >= 4 && v <= 42 ? v : null;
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
