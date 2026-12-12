import type { LangCode } from './langs';
import { dangerCategory } from './safety/rules';

/**
 * Safety-matcher fixtures. Run by Vitest (Node) AND on the phone from the debug screen,
 * so we know the rules behave the same under Hermes as under V8.
 */
export const DANGER_TRUE: ReadonlyArray<[text: string, lang: LangCode]> = [
  ['I am bleeding a lot', 'en'],
  ['baby not moving since morning', 'en'],
  ['I have a headache and swelling', 'en'],
  ['ರಕ್ತಸ್ರಾವವಾಗುತ್ತಿದೆ', 'kn'],
  ['ಮಗು ಅಲುಗಾಡುತ್ತಿಲ್ಲ', 'kn'],
  ['ತುಂಬಾ ತಲೆ ನೋವು ಇದೆ ಮತ್ತು ಕಾಲು ಊದಿಕೊಂಡಿದೆ', 'kn'],
  ['खून आ रहा है', 'hi'],
  ['बच्चा हिल नहीं रहा', 'hi'],
  ['बहुत तेज़ सिरदर्द है और धुंधला दिख रहा है', 'hi'],
  ['रक्तस्राव होत आहे', 'mr'],
  ['बाळ हलत नाही', 'mr'],
  ['இரத்தம் வருகிறது', 'ta'],
  ['குழந்தை அசையவில்லை', 'ta'],
  // Spoken (not written) forms: what mothers actually say
  ['காலைல இருந்து ரொம்ப தலை வலிக்குது, கால் வீங்கிருக்கு', 'ta'],
  ['முகம் வீங்கியிருக்கு', 'ta'],
  ['கண்ணு மங்கலா தெரியுது', 'ta'],
  ['मेरा पैर सूजा हुआ है', 'hi'],
  ['सिर में बहुत दर्द है', 'hi'],
  ['bleeding', 'kn'], // English words in any language (code-mixing)
];

/** Everyday sentences that the OLD matcher wrongly flagged (vowel signs stripped) or negations. */
export const DANGER_FALSE: ReadonlyArray<[text: string, lang: LangCode]> = [
  ['मैंने खाना खाया', 'hi'], // food, not blood (खाना vs खून)
  ['अस्पताल बहुत दूर है', 'hi'], // far, not seizure (दूर vs दौरा)
  ['दवाखाना दूर आहे', 'mr'],
  ['ಆಸ್ಪತ್ರೆ ತುಂಬಾ ದೂರ ಇದೆ', 'kn'],
  ['ರಕ್ತಸ್ರಾವ ಇಲ್ಲ', 'kn'],
  ['நான் சாப்பிட்டேன்', 'ta'],
  ['there is no bleeding', 'en'],
  ['I am not bleeding now', 'en'],
  ['खून नहीं आ रहा', 'hi'],
  ['I am fit and fine', 'en'],
  ['husband will take me on his bike', 'en'],
  ['आज सूजी का हलवा बनाया', 'hi'], // semolina, not swelling
  ['தலை வலிக்குது', 'ta'], // an ordinary headache is not a danger sign; a severe one is
  ['கால் வலிக்குது', 'ta'],
];

export type SelfTestResult = {
  passed: number;
  failed: { text: string; lang: LangCode; expected: boolean }[];
  features: { unicodeProperty: boolean; lookbehind: boolean; normalize: boolean };
};

function feature(fn: () => boolean): boolean {
  try {
    return fn();
  } catch {
    return false;
  }
}

export function runSafetySelfTest(): SelfTestResult {
  const failed: SelfTestResult['failed'] = [];
  let passed = 0;
  for (const [text, lang] of DANGER_TRUE) {
    if (dangerCategory(text, lang) !== null) passed++;
    else failed.push({ text, lang, expected: true });
  }
  for (const [text, lang] of DANGER_FALSE) {
    if (dangerCategory(text, lang) === null) passed++;
    else failed.push({ text, lang, expected: false });
  }
  return {
    passed,
    failed,
    features: {
      unicodeProperty: feature(() => /\p{M}/u.test('ा')),
      lookbehind: feature(() => new RegExp('(?<![a-z])b', 'u').test('1b')),
      normalize: feature(() => 'क़'.normalize('NFC').length >= 1),
    },
  };
}
