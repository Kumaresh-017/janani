import { LANGS, parseYesNo, type LangCode } from '@janani/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { api, ApiError } from '@/lib/api';
import { logger } from '@/lib/log';
import { say, sayLines, sayOptions, stopSpeaking, type Line, type SpokenOption } from '@/voice/player';
import { useVoiceRecorder } from '@/voice/recorder';
import { lineText } from '@/ui/kit';

/** Re-ask once if she has done nothing this long after the question (docs/user-flows.md). */
const IDLE_REASK_MS = 7000;

/**
 * One spoken question: plays it, listens when she taps the mic, and handles misses the same
 * way everywhere: 1st miss re-asks, 2nd says "tap a picture" (mic hidden), 3rd "your ASHA
 * will help". If speech-to-text is unavailable (offline, no credit) it goes straight to tiles.
 */
export function useAsk<T>(o: {
  lang: LangCode;
  lines: readonly Line[];
  /** Selectable options to speak and highlight one by one after `lines`. */
  options?: readonly SpokenOption[];
  onOption?: (index: number) => void;
  /** Automatically start listening after speaking `lines` (and `options`) so no tap is required. */
  autoListen?: boolean;
  reask?: string;
  /** Sent to /stt so expected answers (e.g. "bleeding" to a question about it) are not flagged. */
  question?: string;
  parse?: (text: string) => T | null;
  onAnswer?: (value: T, heard: string) => void;
}) {
  const { lang } = o;
  const [speaking, setSpeaking] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [misses, setMisses] = useState(0);
  const [heard, setHeard] = useState<string | null>(null);
  const touched = useRef(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opts = useRef(o);
  opts.current = o;
  const key = JSON.stringify({ lines: o.lines, options: o.options });

  const clearIdle = () => { if (idleTimer.current) clearTimeout(idleTimer.current); idleTimer.current = null; };

  const play = useCallback(async (lines?: readonly Line[], withOptions = !lines) => {
    clearIdle();
    setSpeaking(true);
    const spokenOpts = withOptions ? opts.current.options : undefined;
    if (spokenOpts && spokenOpts.length > 0) {
      await sayOptions(lines ?? opts.current.lines, spokenOpts, lang, opts.current.onOption);
    } else {
      await sayLines(lines ?? opts.current.lines, lang);
    }
    setSpeaking(false);
  }, [lang]);

  // Ask on arrival; read options (highlighting each), then auto-listen if enabled; re-ask after 7 s if silent.
  useEffect(() => {
    touched.current = false;
    let alive = true;
    void play().then(() => {
      if (!alive || touched.current) return;
      if (opts.current.autoListen && opts.current.parse) {
        void recorderRef.current.start();
        return;
      }
      idleTimer.current = setTimeout(() => {
        if (!touched.current) void play([{ id: opts.current.reask ?? opts.current.lines.at(-1)!.id, params: opts.current.lines.at(-1)!.params }], false);
      }, IDLE_REASK_MS);
    });
    return () => { alive = false; clearIdle(); stopSpeaking(); opts.current.onOption?.(-1); };
  }, [key, play]);

  const touch = useCallback(() => { touched.current = true; clearIdle(); opts.current.onOption?.(-1); }, []);

  const miss = useCallback((unavailable = false) => {
    setMisses((m) => {
      const n = unavailable ? Math.max(m + 1, 2) : m + 1;
      const id = n === 1 ? opts.current.reask ?? 'common.notHeard' : n === 2 ? 'common.tapPicture' : 'common.ashaWillHelp';
      // Rule 6: no answer in 10 s → ask again and listen for another 10 s; after that, tap/type fallback.
      void play([{ id }]).then(() => {
        if (n === 1 && !unavailable && opts.current.autoListen && !touched.current) void recorderRef.current.start();
      });
      return n;
    });
  }, [play]);

  const recorder = useVoiceRecorder(async (rec) => {
    if (!rec) return miss();
    const { parse, onAnswer, question } = opts.current;
    if (!parse) return;
    setThinking(true);
    try {
      const r = await api.stt(rec.uri, LANGS[lang].voice === 'sarvam' ? lang : 'auto', question);
      setHeard(r.text);
      const v = r.text.trim() ? parse(r.text) : null;
      logger.info('voice', 'heard', { chars: r.text.length, understood: v != null });
      if (v == null) miss();
      else onAnswer?.(v, r.text);
    } catch (e) {
      logger.warn('voice', 'speech-to-text failed', { code: e instanceof ApiError ? e.code : String(e) });
      miss(true);
    } finally {
      setThinking(false);
    }
  });
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;

  // Mic refused (now or earlier): tell her to tap a picture instead of leaving a dead button.
  useEffect(() => {
    if (recorder.phase === 'denied') miss(true);
  }, [recorder.phase, miss]);

  return {
    speaking,
    thinking,
    misses,
    heard,
    /** After 2 misses only the tiles are offered. */
    tilesOnly: misses >= 2,
    replay: () => { touch(); void play(); },
    touch,
    /** Speak one line (e.g. a tile's label when tapped), cancelling the re-ask. */
    say: (id: string, params?: Record<string, string | number>) => { touch(); return say(id, lang, params); },
    mic: {
      phase: thinking ? ('thinking' as const) : recorder.phase,
      level: recorder.level,
      start: () => { touch(); void recorder.start(); },
    },
  };
}

/** A tile whose label (in her language or English) appears in what she said. */
export function matchOption<K extends string>(text: string, lang: LangCode, options: readonly { key: K; label: string }[]): K | null {
  const t = text.toLowerCase();
  for (const o of options) {
    const mine = lineText(o.label, lang).toLowerCase();
    const en = lineText(o.label, 'en').toLowerCase();
    if (t.includes(mine) || t.includes(en)) return o.key;
  }
  return null;
}

export function yesNo(text: string): boolean | null {
  const v = parseYesNo(text);
  return v === 'yes' ? true : v === 'no' ? false : null;
}
