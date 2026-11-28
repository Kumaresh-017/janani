import type { Language } from '../i18n';

export type Heard = { text: string; confidence: number | null };

type SpeechRecognitionEvent = { results: SpeechRecognitionResultList };
type SpeechRecognitionErrorEvent = { error: string };
interface SpeechRecognitionInstance {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: SpeechRecognitionEvent) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SR: (new () => SpeechRecognitionInstance) | undefined = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

export const isSupported = !!SR;

let active: SpeechRecognitionInstance | null = null;

export function cancelRecognition(): void {
  active?.abort();
  active = null;
}

export function listen(lang: Language, onPartial?: (t: string) => void, timeoutMs = 15000): Promise<Heard> {
  if (!SR) return Promise.resolve({ text: '', confidence: null });
  cancelRecognition();
  return new Promise((resolve) => {
    const rec = new SR();
    active = rec;
    const bcp47 = lang === 'en' ? 'en-IN' : lang === 'hi' ? 'hi-IN' : lang === 'gu' ? 'gu-IN' : lang === 'mr' ? 'mr-IN' : 'ta-IN';
    rec.lang = bcp47;
    rec.continuous = false;
    rec.interimResults = !!onPartial;

    const timer = setTimeout(() => { rec.stop(); }, timeoutMs);

    rec.onresult = (e) => {
      const last = e.results[e.results.length - 1];
      if (last) {
        const text = last[0]?.transcript ?? '';
        if (!last.isFinal && onPartial) { onPartial(text); return; }
        clearTimeout(timer);
        active = null;
        resolve({ text, confidence: last[0]?.confidence ?? null });
      }
    };
    rec.onerror = () => { clearTimeout(timer); active = null; resolve({ text: '', confidence: null }); };
    rec.onend = () => { clearTimeout(timer); active = null; resolve({ text: '', confidence: null }); };
    rec.start();
  });
}
