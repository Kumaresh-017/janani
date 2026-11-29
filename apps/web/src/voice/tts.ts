import type { Language, TranslationKey } from '../i18n';
import { t } from '../i18n';

type AudioFile = string;

// Pre-recorded MP3 map per language
// English uses browser TTS so the spoken text always matches what's shown on screen.
// Pre-recorded MP3s are only used for Indian languages where browser TTS voice quality is poor.
const AUDIO_MAP: Partial<Record<Language, Partial<Record<TranslationKey, AudioFile>>>> = {
  ta: {
    'flow.greeting':               'ta_onb_01.mp3',
    'flow.ask.name':               'ta_onb_01.mp3',
    'onb.ask.phone':               'ta_onb_phone.mp3',
    'onb.ask.pregnancy':           'ta_onb_pregnancy.mp3',
    'flow.ask.transport':          'ta_onb_transport.mp3',
    'onb.ask.companionName':        'ta_onb_companion_name.mp3',
    'flow.ask.companion':          'ta_onb_companion.mp3',
    'onb.ask.companionRelation':   'ta_onb_companion_relation.mp3',
    'flow.ask.money':              'ta_onb_money.mp3',
    'flow.ask.hospital':           'ta_onb_hospital.mp3',
    'flow.ask.bloodDonor':         'ta_onb_blood.mp3',
    'onb.ask.rchHave':             'ta_onb_rch_have.mp3',
    'onb.ask.rchNumber':           'ta_onb_rch_number.mp3',
    'meet.intro':                  'ta_meet_01.mp3',
    'lang.question':               'ta_lang_01.mp3',
    'sos.sent.title':              'ta_sos_01.mp3',
    'safety.dangerSigns':          'ta_sos_02.mp3',
  },
  hi: {
    'flow.greeting':               'hi_onb_01.mp3',
    'flow.ask.name':               'hi_onb_01.mp3',
    'onb.ask.phone':               'hi_onb_phone.mp3',
    'onb.ask.pregnancy':           'hi_onb_pregnancy.mp3',
    'flow.ask.transport':          'hi_onb_transport.mp3',
    'onb.ask.companionName':        'hi_onb_companion_name.mp3',
    'flow.ask.companion':          'hi_onb_companion.mp3',
    'onb.ask.companionRelation':   'hi_onb_companion_relation.mp3',
    'flow.ask.money':              'hi_onb_money.mp3',
    'flow.ask.hospital':           'hi_onb_hospital.mp3',
    'flow.ask.bloodDonor':         'hi_onb_blood.mp3',
    'onb.ask.rchHave':             'hi_onb_rch_have.mp3',
    'onb.ask.rchNumber':           'hi_onb_rch_number.mp3',
    'meet.intro':                  'hi_meet_01.mp3',
    'sos.sent.title':              'hi_sos_01.mp3',
    'safety.dangerSigns':          'hi_sos_02.mp3',
  },
  gu: {
    'flow.greeting':               'gu_onb_01.mp3',
    'flow.ask.name':               'gu_onb_01.mp3',
    'onb.ask.phone':               'gu_onb_phone.mp3',
    'onb.ask.pregnancy':           'gu_onb_pregnancy.mp3',
    'flow.ask.transport':          'gu_onb_transport.mp3',
    'onb.ask.companionName':        'gu_onb_companion_name.mp3',
    'flow.ask.companion':          'gu_onb_companion.mp3',
    'onb.ask.companionRelation':   'gu_onb_companion_relation.mp3',
    'flow.ask.money':              'gu_onb_money.mp3',
    'flow.ask.hospital':           'gu_onb_hospital.mp3',
    'flow.ask.bloodDonor':         'gu_onb_blood.mp3',
    'onb.ask.rchHave':             'gu_onb_rch_have.mp3',
    'onb.ask.rchNumber':           'gu_onb_rch_number.mp3',
    'meet.intro':                  'gu_meet_01.mp3',
    'sos.sent.title':              'gu_sos_01.mp3',
    'safety.dangerSigns':          'gu_sos_02.mp3',
  },
  mr: {
    'flow.greeting':               'mr_onb_01.mp3',
    'flow.ask.name':               'mr_onb_01.mp3',
    'onb.ask.phone':               'mr_onb_phone.mp3',
    'onb.ask.pregnancy':           'mr_onb_pregnancy.mp3',
    'flow.ask.transport':          'mr_onb_transport.mp3',
    'onb.ask.companionName':        'mr_onb_companion_name.mp3',
    'flow.ask.companion':          'mr_onb_companion.mp3',
    'onb.ask.companionRelation':   'mr_onb_companion_relation.mp3',
    'flow.ask.money':              'mr_onb_money.mp3',
    'flow.ask.hospital':           'mr_onb_hospital.mp3',
    'flow.ask.bloodDonor':         'mr_onb_blood.mp3',
    'onb.ask.rchHave':             'mr_onb_rch_have.mp3',
    'onb.ask.rchNumber':           'mr_onb_rch_number.mp3',
    'meet.intro':                  'mr_meet_01.mp3',
    'sos.sent.title':              'mr_sos_01.mp3',
    'safety.dangerSigns':          'mr_sos_02.mp3',
  },
};

let currentAudio: HTMLAudioElement | null = null;

function pickVoice(bcp47: string): SpeechSynthesisVoice | null {
  const voices = speechSynthesis.getVoices();
  const isFemale = (v: SpeechSynthesisVoice) => /female|woman|girl|zira|samantha|moira|karen|victoria|veena|google\s+(hindi|tamil|marathi|gujarati|en)/i.test(v.name) && !/male|man\b/i.test(v.name);
  return (
    voices.find((v) => v.lang === bcp47 && isFemale(v)) ??
    voices.find((v) => v.lang.startsWith(bcp47.slice(0, 2)) && isFemale(v)) ??
    voices.find((v) => v.lang === bcp47) ??
    voices.find((v) => v.lang.startsWith(bcp47.slice(0, 2))) ??
    null
  );
}

export function cancelSpeech(): void {
  speechSynthesis.cancel();
  if (currentAudio) { currentAudio.pause(); currentAudio = null; }
}

export async function speak(key: TranslationKey, lang: Language, params?: Record<string, string | number>): Promise<void> {
  cancelSpeech();
  const file = AUDIO_MAP[lang]?.[key];
  if (file) {
    return new Promise((resolve) => {
      const audio = new Audio(`/audio/${file}`);
      currentAudio = audio;
      audio.onended = () => { currentAudio = null; resolve(); };
      audio.onerror = () => { currentAudio = null; resolve(); };
      void audio.play().catch(() => resolve());
    });
  }
  // Browser TTS fallback for unrecorded phrases
  const text = t(key, params, lang);
  return speakText(text, lang);
}

export async function speakText(text: string, lang: Language): Promise<void> {
  cancelSpeech();
  return new Promise((resolve) => {
    const utter = new SpeechSynthesisUtterance(text);
    const bcp47 = lang === 'en' ? 'en-IN' : lang === 'hi' ? 'hi-IN' : lang === 'gu' ? 'gu-IN' : lang === 'mr' ? 'mr-IN' : 'ta-IN';
    utter.lang = bcp47;
    utter.pitch = 1.15;  // slightly higher pitch as female hint for browsers without named female voices
    const voice = pickVoice(bcp47);
    if (voice) utter.voice = voice;
    const timer = setTimeout(resolve, Math.max(text.length * 80, 2000));
    utter.onend = () => { clearTimeout(timer); resolve(); };
    utter.onerror = () => { clearTimeout(timer); resolve(); };
    speechSynthesis.speak(utter);
  });
}
