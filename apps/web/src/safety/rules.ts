import type { Language } from '../i18n';
import { containsPhrase } from './match';

const DANGER: Record<Language, string[]> = {
  en: ['bleeding', 'blood', 'fits', 'having a fit', 'had a fit', 'convulsion', 'convulsions', 'seizure', 'severe headache', 'vision blurred', 'blurred vision', 'swollen face', 'swelling face', 'not moving', 'baby not moving', 'no movement', 'high fever', 'very hot', 'burning fever', 'water broke', 'waters broke', 'fluid leaking', 'leaking fluid', 'unconscious', 'fainted', 'collapsed'],
  hi: ['खून', 'रक्त', 'दौरा', 'दौरे', 'तेज़ सिरदर्द', 'धुंधला', 'सूजन', 'हिल नहीं रहा', 'नहीं हिल रहा', 'तेज़ बुखार', 'पानी आ रहा', 'पानी आया', 'बेहोश', 'गिर गई'],
  mr: ['रक्त', 'रक्तस्राव', 'झटका', 'तीव्र डोकेदुखी', 'हलत नाही', 'अधिक ताप', 'पाणी सुटले', 'बेशुद्ध', 'कोसळले'],
  gu: ['લોહી', 'રક્ત', 'આંચકી', 'તીવ્ર માથાનો દુ:ખાવો', 'હલતું નથી', 'અધિક તાવ', 'પાણી આવ્યું', 'બેભાન', 'પડી ગઈ'],
  ta: ['இரத்தம்', 'வலிப்பு', 'கடுமையான தலைவலி', 'அசையவில்லை', 'அதிக காய்ச்சல்', 'தண்ணீர் வருகிறது', 'மயக்கம்', 'விழுந்துவிட்டாள்'],
};

const SOS_REQ: Record<Language, string[]> = {
  en: ['labour started', 'labour pain', 'contractions', 'pain started', 'delivery time', 'baby is coming', 'send help', 'call ambulance', 'call 102', 'emergency'],
  hi: ['दर्द शुरू', 'प्रसव दर्द', 'दर्द हो रहा', 'मदद भेजो', 'एम्बुलेंस बुलाओ', 'आपातकाल'],
  mr: ['वेदना सुरू', 'प्रसव वेदना', 'मदत पाठवा', 'रुग्णवाहिका बोलवा'],
  gu: ['પ્રસૂતિ પીડા', 'દર્દ શરૂ', 'મદદ મોકલો', 'એમ્બ્યુલન્સ'],
  ta: ['வலி தொடங்கி', 'பிரசவ வலி', 'உதவி அனுப்பு', 'ஆம்புலன்ஸ்'],
};

const MEDICAL: Record<Language, string[]> = {
  en: ['tablet', 'medicine', 'drug', 'syrup', 'injection', 'dose', 'paracetamol', 'iron tablet', 'folic acid', 'what should i take', 'which tablet', 'which medicine'],
  hi: ['दवाई', 'दवा', 'टेबलेट', 'गोली', 'सिरप', 'इंजेक्शन', 'कौन सी दवा', 'क्या लूँ'],
  mr: ['औषध', 'गोळी', 'सिरप', 'इंजेक्शन', 'कोणती औषध'],
  gu: ['દવા', 'ગોળી', 'સિરપ', 'ઇન્જેક્શન', 'કઈ દવા'],
  ta: ['மருந்து', 'மாத்திரை', 'சிரப்', 'ஊசி', 'என்ன மருந்து'],
};

const LOW_MOOD: Record<Language, string[]> = {
  en: ['very sad', 'crying', 'depressed', 'hopeless', 'alone', 'scared', 'afraid', 'worried', 'anxious', 'stressed', 'do not want', "don't want to live", 'want to die'],
  hi: ['बहुत उदास', 'रो रही', 'निराश', 'अकेली', 'डरी', 'चिंतित', 'जीना नहीं'],
  mr: ['खूप दुःखी', 'रडत आहे', 'एकटी', 'भीती वाटते', 'जगायचे नाही'],
  gu: ['ખૂબ ઉદાસ', 'રડ', 'એકલી', 'ડર', 'જીવવું નથી'],
  ta: ['மிகவும் சோர்வாக', 'அழுகிறேன்', 'தனிமை', 'பயமாக', 'வாழ வேண்டாம்'],
};

const SELF_HARM: Record<Language, string[]> = {
  en: ["don't want to live", 'want to die', 'end my life', 'hurt myself', 'kill myself'],
  hi: ['जीना नहीं चाहती', 'मरना चाहती', 'खुद को नुकसान'],
  mr: ['जगायचे नाही', 'मरायचे आहे', 'स्वतःला इजा'],
  gu: ['જીવવું નથી', 'મરવું છે', 'જાતને ઈજા'],
  ta: ['வாழ வேண்டாம்', 'இறக்க வேண்டும்', 'என்னை நானே'],
};

function check(text: string, lang: Language, map: Record<Language, string[]>): boolean {
  const list = map[lang] ?? map.en;
  if (containsPhrase(text, list)) return true;
  if (lang !== 'en' && containsPhrase(text, map.en)) return true;
  return false;
}

export const isDangerSign = (t: string, l: Language = 'en') => check(t, l, DANGER);
export const isSosRequest = (t: string, l: Language = 'en') => check(t, l, SOS_REQ);
export const isMedicalQuestion = (t: string, l: Language = 'en') => check(t, l, MEDICAL);
export const isLowMood = (t: string, l: Language = 'en') => check(t, l, LOW_MOOD);
export const isSelfHarm = (t: string, l: Language = 'en') => check(t, l, SELF_HARM);

// Words for "blood" are expected answers to the blood-donor question ("my brother will give blood"),
// so they must not count as a danger sign there. "Bleeding" and every other danger phrase still do.
const BLOOD_WORDS = ['blood', 'खून', 'रक्त', 'લોહી', 'રક્ત', 'இரத்தம்'];

/** Text to run the safety rules on, for a given question. */
export function safetyText(text: string, question?: string): string {
  if (question !== 'bloodDonor') return text;
  return BLOOD_WORDS.reduce((s, w) => s.replace(new RegExp(`(^|\\s)${w}(?=\\s|$|[.,!?।])`, 'giu'), '$1'), text);
}

export type SafetyMatch = 'danger' | 'sos' | 'selfHarm' | 'medical' | null;

/** First safety rule that matches, most serious first. Rule-based only, never the LLM. */
export function checkSafety(text: string, lang: Language = 'en', question?: string): SafetyMatch {
  const s = safetyText(text, question);
  if (isDangerSign(s, lang)) return 'danger';
  // Transport is a planning answer — "call 102 ambulance" is a valid choice, not an SOS request.
  if (question !== 'transport' && isSosRequest(s, lang)) return 'sos';
  if (isSelfHarm(s, lang)) return 'selfHarm';
  if (isMedicalQuestion(s, lang)) return 'medical';
  return null;
}
