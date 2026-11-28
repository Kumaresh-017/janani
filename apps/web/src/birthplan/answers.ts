export type YesNo = 'yes' | 'no' | 'unclear';
export type PregnancyAnswer = { unit: 'month' | 'week'; value: number };

const YES = /\b(yes|yeah|yep|correct|right|haan|ha|haa|aho|aam|aama|aane|aamaa|ஆம்|हाँ|हां|होय|हो)\b/iu;
const NO = /\b(no|nope|nahi|nako|illa|இல்லை|नहीं|नाही|ના|नाइ)\b/iu;
const DONT_KNOW = /\b(don'?t know|not sure|no idea|pata nahi|maahit nahi|thertu|தெரியவில்லை|पता नहीं|माहित नाही|ખબર નથી|தெரியாது)\b/iu;

const MONTHS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9,
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9,
  पहला: 1, दूसरा: 2, तीसरा: 3, चौथा: 4, पाँचवाँ: 5,
  छठा: 6, सातवाँ: 7, आठवाँ: 8, नौवाँ: 9,
  पहिला: 1, दुसरा: 2, तिसरा: 3, पाचवा: 5,
  सहावा: 6, सातवा: 7, आठवा: 8, नववा: 9,
  முதல்: 1, இரண்டாம்: 2, மூன்றாம்: 3, நான்காம்: 4, ஐந்தாம்: 5,
  ஆறாம்: 6, ஏழாம்: 7, எட்டாம்: 8, ஒன்பதாம்: 9,
};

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
  const clean = text.replace(/^(my name is|i am|i'm|mera naam|mera naam hai|naam|என் பெயர்|माझे नाव|मेरा नाम|मारू नाम)\s+/iu, '').trim();
  if (!clean || clean.length < 2 || /^\d+$/.test(clean)) return null;
  return clean.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ').slice(0, 40);
}

export function parsePregnancy(text: string): PregnancyAnswer | null {
  // "28 weeks" / "week 28"
  const wm = text.match(/(\d+)\s*(?:week|weeks|வாரம்|सप्ताह|आठवडा|सप्ताह)/iu);
  if (wm) {
    const v = parseInt(wm[1], 10);
    if (v >= 1 && v <= 42) return { unit: 'week', value: v };
  }
  // "7 months" / "month 7" / "seventh month"
  const mm = text.match(/(\d+)\s*(?:month|months|महीना|मास|माहिना|மாதம்)/iu);
  if (mm) {
    const v = parseInt(mm[1], 10);
    if (v >= 1 && v <= 9) return { unit: 'month', value: v };
  }
  // word numbers
  for (const [word, num] of Object.entries(MONTHS)) {
    if (new RegExp(`\\b${word}\\b`, 'iu').test(text)) {
      if (/week/iu.test(text)) return { unit: 'week', value: num };
      return { unit: 'month', value: num };
    }
  }
  return null;
}

export function weeksPregnant(a: PregnancyAnswer): number {
  return a.unit === 'week' ? a.value : a.value * 4 + 2;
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
