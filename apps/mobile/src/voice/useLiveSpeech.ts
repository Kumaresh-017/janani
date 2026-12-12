import { ENDPOINT_DEFAULTS } from '@janani/shared';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';

import { logger } from '@/lib/log';
import { stopSpeaking } from './player';
import type { MicPhase } from './recorder';
import { hasLiveSpeech, LiveSpeech } from '../../modules/live-speech';

/**
 * Real-time on-device streaming speech recognition hook (Android SpeechRecognizer).
 * - Streams partial words live via `onPartial(text)` so text fields update word-by-word.
 * - Waits up to `noSpeechMs` (10 s) for speech to start; once speech starts, finalizes after
 *   `silenceMs` (2 s) of silence (or on native `onResult`).
 * - Calls `onFinal(text)` with the captured transcript, or `null` if 10 s elapsed with no speech.
 */
export function useLiveSpeech(opts: {
  locale: string;
  onPartial: (text: string) => void;
  onFinal: (text: string | null) => void;
  noSpeechMs?: number;
  silenceMs?: number;
}) {
  const [phase, setPhase] = useState<MicPhase>('idle');
  const [level, setLevel] = useState(-60);
  const phaseRef = useRef<MicPhase>('idle');
  const setMicPhase = useCallback((p: MicPhase) => { phaseRef.current = p; setPhase(p); }, []);

  const optsRef = useRef(opts);
  optsRef.current = opts;

  const latestText = useRef('');
  const startedAt = useRef(0);
  const noSpeechTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (noSpeechTimer.current) { clearTimeout(noSpeechTimer.current); noSpeechTimer.current = null; }
    if (silenceTimer.current) { clearTimeout(silenceTimer.current); silenceTimer.current = null; }
  }, []);

  const finish = useCallback((text: string | null) => {
    if (!activeRef.current) return;
    activeRef.current = false;
    clearTimers();
    void LiveSpeech?.cancel().catch(() => {});
    setMicPhase('idle');
    setLevel(-60);
    const cleaned = text?.trim() || null;
    logger.info('voice', 'live speech done', { chars: cleaned?.length ?? 0 });
    optsRef.current.onFinal(cleaned);
  }, [clearTimers, setMicPhase]);

  const cancel = useCallback(() => {
    activeRef.current = false;
    clearTimers();
    void LiveSpeech?.cancel().catch(() => {});
    setMicPhase('idle');
    setLevel(-60);
  }, [clearTimers, setMicPhase]);

  const start = useCallback(async (overrideNoSpeechMs?: number) => {
    if (!hasLiveSpeech || !LiveSpeech) {
      logger.warn('voice', 'LiveSpeech native module not available');
      setMicPhase('idle');
      return;
    }
    if (phaseRef.current === 'listening') {
      finish(latestText.current || null);
      return;
    }
    if (phaseRef.current === 'starting') return;

    setMicPhase('starting');
    stopSpeaking();

    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      setMicPhase('denied');
      return;
    }

    latestText.current = '';
    startedAt.current = Date.now();
    activeRef.current = true;
    clearTimers();

    const waitMs = overrideNoSpeechMs ?? optsRef.current.noSpeechMs ?? ENDPOINT_DEFAULTS.noSpeechMs;
    noSpeechTimer.current = setTimeout(() => {
      if (activeRef.current && !latestText.current) {
        finish(null);
      }
    }, waitMs);

    try {
      setMicPhase('listening');
      await LiveSpeech.start(optsRef.current.locale);
    } catch (e) {
      logger.warn('voice', 'live speech start failed', { error: String(e) });
      cancel();
    }
  }, [cancel, clearTimers, finish, setMicPhase]);

  useEffect(() => {
    if (!hasLiveSpeech || !LiveSpeech) return;
    const s1 = LiveSpeech.addListener('onPartial', ({ text }) => {
      if (!activeRef.current || !text) return;
      latestText.current = text;
      optsRef.current.onPartial(text);
      if (noSpeechTimer.current) { clearTimeout(noSpeechTimer.current); noSpeechTimer.current = null; }
      if (silenceTimer.current) clearTimeout(silenceTimer.current);
      const silenceMs = optsRef.current.silenceMs ?? ENDPOINT_DEFAULTS.silenceMs;
      silenceTimer.current = setTimeout(() => {
        if (activeRef.current) finish(latestText.current);
      }, silenceMs);
    });
    const s2 = LiveSpeech.addListener('onResult', ({ text }) => {
      if (!activeRef.current) return;
      const finalTxt = text?.trim() || latestText.current;
      if (finalTxt) {
        optsRef.current.onPartial(finalTxt);
        finish(finalTxt);
      } else {
        // Android returned empty result early: keep listening if we still have time in the 10s window
        const waitMs = optsRef.current.noSpeechMs ?? ENDPOINT_DEFAULTS.noSpeechMs;
        if (Date.now() - startedAt.current < waitMs - 800) {
          void LiveSpeech.start(optsRef.current.locale).catch(() => {});
        } else {
          finish(null);
        }
      }
    });
    const s3 = LiveSpeech.addListener('onVolume', ({ db }) => {
      if (activeRef.current) setLevel(db);
    });
    const s4 = LiveSpeech.addListener('onError', ({ code }) => {
      if (!activeRef.current) return;
      // If we already captured partial words, finalize with them.
      if (latestText.current) {
        finish(latestText.current);
        return;
      }
      // Android SpeechRecognizer times out early (code 6/7) before our 10s window: restart seamlessly.
      const waitMs = optsRef.current.noSpeechMs ?? ENDPOINT_DEFAULTS.noSpeechMs;
      if ((code === 6 || code === 7) && Date.now() - startedAt.current < waitMs - 800) {
        void LiveSpeech.start(optsRef.current.locale).catch(() => {});
      } else {
        finish(null);
      }
    });
    return () => {
      s1.remove(); s2.remove(); s3.remove(); s4.remove();
      cancel();
    };
  }, [cancel, finish]);

  return { start, cancel, phase, level };
}
