import type { Language, TranslationKey } from '../i18n';
import { t } from '../i18n';
import { base } from '../lib/base';

import { AUDIO_MANIFEST } from './audioManifest';
import { textHash } from './audioHash';

/**
 * Pre-recorded female voice (Google TTS, see scripts/generate-audio.py) for a phrase, but only
 * when the recording was made from exactly the text shown now. Otherwise returns null and the
 * phrase is spoken with the browser voice instead.
 */
export function audioFor(key: TranslationKey, lang: Language, params?: Record<string, string | number>): string | null {
  const recorded = AUDIO_MANIFEST[lang]?.[key];
  if (!recorded || recorded !== textHash(t(key, params, lang))) return null;
  return base(`/audio/${lang}/${encodeURIComponent(key)}.mp3`);
}

let currentAudio: HTMLAudioElement | null = null;
let settleCurrent: ((r: 'ended' | 'error' | 'cancelled') => void) | null = null;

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
  settleCurrent?.('cancelled');
  settleCurrent = null;
}

export async function speak(key: TranslationKey, lang: Language, params?: Record<string, string | number>): Promise<void> {
  cancelSpeech();
  const src = audioFor(key, lang, params);
  if (src) {
    const result = await new Promise<'ended' | 'error' | 'cancelled'>((resolve) => {
      const audio = new Audio(src);
      currentAudio = audio;
      const done = (r: 'ended' | 'error' | 'cancelled') => {
        if (settleCurrent !== done) return;
        settleCurrent = null;
        if (currentAudio === audio) currentAudio = null;
        resolve(r);
      };
      settleCurrent = done;
      audio.onended = () => done('ended');
      audio.onerror = () => done('error');
      audio.play().catch(() => done('error'));
    });
    if (result !== 'error') return;
  }
  // No matching recording (or it failed to load): use the browser voice for the same text.
  return speakText(t(key, params, lang), lang);
}

/** Speak several phrases one after another. */
export async function speakAll(keys: TranslationKey[], lang: Language): Promise<void> {
  for (const key of keys) await speak(key, lang);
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
