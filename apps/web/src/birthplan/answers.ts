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
  // Marathi cardinals (unique to Marathi script/words)
  दोन: 2, पाच: 5, सहा: 6, नऊ: 9, दहा: 10,
  अकरा: 11, बारा: 12, तेरा: 13, चौदा: 14, पंधरा: 15, सोळा: 16, सतरा: 17, अठरा: 18, एकोणीस: 19, वीस: 20,
  पहिला: 1, दुसरा: 2, तिसरा: 3, पाचवा: 5, सहावा: 6, सातवा: 7, आठवा: 8, नववा: 9,
  // Gujarati cardinals + ordinals 1–20
  એક: 1, બે: 2, ત્રણ: 3, ચાર: 4, પાંચ: 5, છ: 6, સાત: 7, આઠ: 8, નવ: 9, દસ: 10,
  અગિયાર: 11, બાર: 12, તેર: 13, ચૌદ: 14, પંદર: 15, સોળ: 16, સત્તર: 17, અઢાર: 18, ઓગણીસ: 19, વીસ: 20,
  પહેલો: 1, બીજો: 2, ત્રીજો: 3, ચોથો: 4, પાંચમો: 5, છઠ્ઠો: 6, સાતમો: 7, આઠમો: 8, નવમો: 9,
  // Tamil cardinals + ordinals 1–20
  ஒன்று: 1, இரண்டு: 2, மூன்று: 3, நான்கு: 4, ஐந்து: 5, ஆறு: 6, ஏழு: 7, எட்டு: 8, ஒன்பது: 9, பத்து: 10,
  பதினொன்று: 11, பன்னிரண்டு: 12, பதின்மூன்று: 13, பதினான்கு: 14, பதினைந்து: 15,
  பதினாறு: 16, பதினேழு: 17, பதினெட்டு: 18, பத்தொன்பது: 19, இருபது: 20,
  முதல்: 1, இரண்டாம்: 2, மூன்றாம்: 3, நான்காம்: 4, ஐந்தாம்: 5,
  ஆறாம்: 6, ஏழாம்: 7, எட்டாம்: 8, ஒன்பதாம்: 9, பத்தாம்: 10,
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
