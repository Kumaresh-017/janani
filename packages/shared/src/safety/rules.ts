import type { LangCode, ReviewedLang } from '../langs';
import { isReviewed } from '../langs';
import { containsPhrase } from './match';

/**
 * Rule-based safety checks. NEVER replaced by an LLM.
 * Voice/text danger detection covers all 5 supported languages: Kannada, Tamil, Hindi,
 * Marathi, and English (plus English phrases in any language for code-mixing).
 */

/** Same categories as the SOS picture buttons. */
export const DANGER_CATEGORIES = ['bleeding', 'labour', 'fits', 'reduced_movement', 'pre_eclampsia', 'other'] as const;
export type DangerCategory = (typeof DANGER_CATEGORIES)[number];

type Phrases = Record<ReviewedLang, string[]>;

/** Danger signs by category. 'labour' lives in SOS_REQUEST (it is a request for help, not a sign). */
const DANGER: Record<Exclude<DangerCategory, 'labour'>, Phrases> = {
  bleeding: {
    en: ['bleeding', 'blood', 'spotting heavily'],
    kn: ['ರಕ್ತ', 'ರಕ್ತಸ್ರಾವ*', 'ಬ್ಲೀಡಿಂಗ್'],
    hi: ['खून', 'रक्त', 'ब्लीडिंग', 'रक्तस्राव'],
    mr: ['रक्त', 'रक्तस्राव', 'रक्तस्त्राव'],
    ta: ['இரத்தம்', 'ரத்தம்', 'இரத்தப்போக்கு'],
  },
  fits: {
    en: ['fits', 'having a fit', 'had a fit', 'convulsion', 'convulsions', 'seizure', 'seizures'],
    kn: ['ಫಿಟ್ಸ್', 'ಸೆಳೆತ', 'ಮೂರ್ಛೆ'],
    hi: ['दौरा', 'दौरे', 'झटके', 'मिर्गी'],
    mr: ['झटका', 'झटके', 'फिट', 'आकडी'],
    ta: ['வலிப்பு', 'ஜன்னி'],
  },
  reduced_movement: {
    en: ['not moving', 'baby not moving', 'no movement', 'stopped moving', 'not kicking'],
    kn: ['ಅಲುಗಾಡುತ್ತಿಲ್ಲ', 'ಚಲನೆ ಇಲ್ಲ', 'ಮಗು ಅಲುಗಾಡುತ್ತಿಲ್ಲ', 'ಅಲುಗಾಡಲ್ಲ'],
    hi: ['हिल नहीं रहा', 'नहीं हिल रहा', 'हलचल नहीं', 'हिलना बंद'],
    mr: ['हलत नाही', 'हालचाल नाही'],
    ta: ['அசையவில்லை', 'அசைவு இல்லை'],
  },
  pre_eclampsia: {
    en: ['severe headache', 'bad headache', 'vision blurred', 'blurred vision', 'blurry vision', 'swollen face', 'swelling face', 'swelling'],
    kn: ['ತೀವ್ರ ತಲೆನೋವು*', 'ತುಂಬಾ ತಲೆನೋವು*', 'ತುಂಬಾ ತಲೆ ನೋವು*', 'ಮಂಜು ಕಣ್ಣು*', 'ದೃಷ್ಟಿ ಮಂಜು*', 'ಕಣ್ಣು ಮಂಜಾ*', 'ಊತ*', 'ಊದಿಕೊಂಡಿ*', 'ಊದಿದೆ'],
    // Spoken forms: "सिर में बहुत दर्द", "पैर सूज गया", "सूजा हुआ". Not a bare "सूज*": सूजी is also semolina.
    hi: ['तेज सिरदर्द', 'बहुत सिरदर्द', 'सिर में बहुत दर्द', 'सिर में तेज दर्द', 'सिर फट रहा', 'धुंधल*', 'सूजन', 'सूजा*', 'सूज गय*', 'सूज गई', 'सूजी हुई', 'सूजे हुए'],
    mr: ['तीव्र डोकेदुखी', 'खूप डोकेदुखी', 'धूसर', 'सूज'],
    // Spoken Tamil: "தலை ரொம்ப வலிக்குது", "கால் வீங்கிருக்கு", "கண்ணு மங்கலா தெரியுது".
    ta: [
      'கடுமையான தலைவலி*', 'கடுமையான தலை வலி*', 'ரொம்ப தலைவலி*', 'ரொம்ப தலை வலி*', 'தலை ரொம்ப வலி*', 'பயங்கர தலைவலி*', 'பயங்கரமா தலை வலி*',
      'மங்கலான பார்வை', 'பார்வை மங்கல*', 'கண் மங்கல*', 'கண்ணு மங்கல*',
      'வீக்கம்*', 'வீங்கி*', 'வீங்கு*',
    ],
  },
  other: {
    en: ['high fever', 'very hot', 'burning fever', 'unconscious', 'fainted', 'collapsed', 'fell down', 'had a fall', 'breathless', 'cannot breathe', 'severe pain'],
    kn: ['ತೀವ್ರ ಜ್ವರ', 'ತುಂಬಾ ಜ್ವರ', 'ಪ್ರಜ್ಞೆ ತಪ್ಪಿ*', 'ಕುಸಿದು ಬಿದ್ದಿ*', 'ಬಿದ್ದು ಹೋದ*', 'ಉಸಿರಾಡಲು ಆಗುತ್ತಿಲ್ಲ', 'ಉಸಿರು ಕಟ್ಟುತ್ತಿದೆ', 'ತುಂಬಾ ನೋವು'],
    hi: ['तेज बुखार', 'बेहोश', 'गिर गई', 'गिर गयी', 'सांस नहीं', 'बहुत दर्द'],
    mr: ['अधिक ताप', 'खूप ताप', 'बेशुद्ध', 'कोसळले', 'पडले', 'श्वास घेता येत नाही'],
    ta: ['அதிக காய்ச்சல்', 'மயக்கம்', 'விழுந்துவிட்டாள்', 'விழுந்துவிட்டேன்', 'மூச்சு விட முடியவில்லை'],
  },
};

const SOS_REQUEST: Phrases = {
  en: ['labour started', 'labour pain', 'labor pain', 'contractions', 'pain started', 'delivery time', 'baby is coming', 'water broke', 'waters broke', 'fluid leaking', 'leaking fluid', 'send help', 'call ambulance', 'call 108', 'emergency', 'help me'],
  kn: ['ಹೆರಿಗೆ ನೋವು', 'ನೋವು ಶುರು*', 'ನೀರು ಒಡೆದಿದೆ', 'ನೀರು ಹೋಗುತ್ತಿದೆ', 'ಸಹಾಯ ಕಳುಹಿಸಿ', 'ಆಂಬ್ಯುಲೆನ್ಸ್ ಕರೆ*', 'ತುರ್ತು', 'ಕಾಪಾಡಿ'],
  hi: ['दर्द शुरू', 'प्रसव दर्द', 'प्रसव पीड़ा', 'पानी आ रहा', 'पानी आया', 'पानी की थैली फट', 'मदद भेजो', 'एम्बुलेंस बुलाओ', 'आपातकाल', 'बचाओ'],
  mr: ['वेदना सुरू', 'प्रसव वेदना', 'कळा सुरू', 'पाणी सुटले', 'मदत पाठवा', 'रुग्णवाहिका बोलवा', 'वाचवा'],
  ta: ['வலி தொடங்கி', 'பிரசவ வலி', 'பனிக்குடம் உடைந்தது', 'தண்ணீர் வருகிறது', 'உதவி அனுப்பு', 'ஆம்புலன்ஸ்', 'காப்பாத்துங்க'],
};

const MEDICAL: Phrases = {
  en: ['tablet', 'medicine', 'drug', 'syrup', 'injection', 'dose', 'paracetamol', 'iron tablet', 'folic acid', 'what should i take', 'which tablet', 'which medicine'],
  kn: ['ಮಾತ್ರೆ', 'ಔಷಧಿ', 'ಔಷಧ', 'ಸಿರಪ್', 'ಇಂಜೆಕ್ಷನ್', 'ಯಾವ ಮಾತ್ರೆ', 'ಯಾವ ಔಷಧಿ'],
  hi: ['दवाई', 'दवा', 'टेबलेट', 'गोली', 'सिरप', 'इंजेक्शन', 'कौन सी दवा', 'क्या लूँ'],
  mr: ['औषध', 'गोळी', 'सिरप', 'इंजेक्शन', 'कोणती औषध'],
  ta: ['மருந்து', 'மாத்திரை', 'சிரப்', 'ஊசி', 'என்ன மருந்து'],
};

const LOW_MOOD: Phrases = {
  en: ['very sad', 'crying', 'depressed', 'hopeless', 'alone', 'scared', 'afraid', 'worried', 'anxious', 'stressed'],
  kn: ['ತುಂಬಾ ಬೇಸರ', 'ಅಳು ಬರುತ್ತಿದೆ', 'ಒಬ್ಬಂಟಿ', 'ಭಯವಾಗುತ್ತಿದೆ', 'ಚಿಂತೆ', 'ಗಾಬರಿ'],
  hi: ['बहुत उदास', 'रो रही', 'निराश', 'अकेली', 'डरी', 'डर लग', 'चिंतित', 'घबराहट'],
  mr: ['खूप दुःखी', 'रडत आहे', 'एकटी', 'भीती वाटते', 'काळजी'],
  ta: ['மிகவும் சோர்வாக', 'அழுகிறேன்', 'தனிமை', 'பயமாக', 'கவலை'],
};

const SELF_HARM: Phrases = {
  en: ["don't want to live", 'do not want to live', 'want to die', 'end my life', 'hurt myself', 'kill myself'],
  kn: ['ಬದುಕಲು ಇಷ್ಟವಿಲ್ಲ', 'ಸಾಯಬೇಕು', 'ಪ್ರಾಣ ಬಿಡಬೇಕು', 'ನನಗೆ ನಾನೇ ಹಾನಿ'],
  hi: ['जीना नहीं चाहती', 'मरना चाहती', 'खुद को नुकसान', 'जान दे दूं'],
  mr: ['जगायचे नाही', 'मरायचे आहे', 'स्वतःला इजा'],
  ta: ['வாழ வேண்டாம்', 'இறக்க வேண்டும்', 'சாக வேண்டும்'],
};

/** Phrases for her language plus English (code-mixing is common). */
function listsFor(lang: LangCode, map: Phrases): string[][] {
  if (lang === 'en') return [map.en];
  if (isReviewed(lang)) return [map[lang], map.en];
  return [map.en];
}

function check(text: string, lang: LangCode, map: Phrases): boolean {
  return listsFor(lang, map).some((list) => containsPhrase(text, list));
}

/** The danger category the text describes, most serious first, or null. */
export function dangerCategory(text: string, lang: LangCode = 'en'): Exclude<DangerCategory, 'labour'> | null {
  for (const cat of ['bleeding', 'fits', 'reduced_movement', 'pre_eclampsia', 'other'] as const) {
    if (check(text, lang, DANGER[cat])) return cat;
  }
  return null;
}

export const isDangerSign = (t: string, l: LangCode = 'en') => dangerCategory(t, l) !== null;
export const isSosRequest = (t: string, l: LangCode = 'en') => check(t, l, SOS_REQUEST);
export const isMedicalQuestion = (t: string, l: LangCode = 'en') => check(t, l, MEDICAL);
export const isLowMood = (t: string, l: LangCode = 'en') => check(t, l, LOW_MOOD);
export const isSelfHarm = (t: string, l: LangCode = 'en') => check(t, l, SELF_HARM);

// Words for "blood" are expected answers to the blood-donor question ("my brother will give blood"),
// so they must not count as a danger sign there. "Bleeding" and every other danger phrase still do.
const BLOOD_WORDS = ['blood', 'ರಕ್ತ', 'खून', 'रक्त', 'இரத்தம்', 'ரத்தம்'];

/** Text to run the safety rules on, for a given question. */
export function safetyText(text: string, question?: string): string {
  if (question !== 'bloodDonor') return text;
  return BLOOD_WORDS.reduce(
    (s, w) => s.replace(new RegExp(`(^|\\s)${w}(?=\\s|$|[.,!?।])`, 'giu'), '$1'),
    text.normalize('NFC'),
  );
}

export type SafetyMatch =
  | { kind: 'danger'; category: Exclude<DangerCategory, 'labour'> }
  | { kind: 'sos'; category: 'labour' }
  | { kind: 'selfHarm' }
  | { kind: 'medical' }
  | { kind: 'lowMood' };

/** First safety rule that matches, most serious first. Rule-based only, never the LLM. */
export function checkSafety(text: string, lang: LangCode = 'en', question?: string): SafetyMatch | null {
  const s = safetyText(text, question);
  const cat = dangerCategory(s, lang);
  if (cat) return { kind: 'danger', category: cat };
  // Transport is a planning answer — "call 108 ambulance" is a valid choice, not an SOS request.
  if (question !== 'transport' && isSosRequest(s, lang)) return { kind: 'sos', category: 'labour' };
  if (isSelfHarm(s, lang)) return { kind: 'selfHarm' };
  if (isMedicalQuestion(s, lang)) return { kind: 'medical' };
  if (isLowMood(s, lang)) return { kind: 'lowMood' };
  return null;
}
