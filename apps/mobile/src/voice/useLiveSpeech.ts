import { classifyVoicePitch, ENDPOINT_DEFAULTS, type VoiceCheckResult } from '@janani/shared';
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
 * - Optionally analyzes vocal pitch (F0) when `analyzeVoice` is true and passes the
 *   classified `VoiceCheckResult` to `onFinal(text, voiceCheck)`.
 */
export function useLiveSpeech(opts: {
  locale: string;
  analyzeVoice?: boolean;
  onPartial: (text: string) => void;
  onFinal: (text: string | null, voiceCheck: VoiceCheckResult) => void;
  noSpeechMs?: number;
  silenceMs?: number;
  /** When true, never auto-stops on silence or Android utterance end; only stops when `start()` is tapped again or `cancel()` is called. */
  manualStop?: boolean;
}) {
  const [phase, setPhase] = useState<MicPhase>('idle');
  const [level, setLevel] = useState(-60);
  const phaseRef = useRef<MicPhase>('idle');
  const setMicPhase = useCallback((p: MicPhase) => { phaseRef.current = p; setPhase(p); }, []);

  const optsRef = useRef(opts);
  optsRef.current = opts;

  const latestText = useRef('');
  const committedText = useRef('');
  const voiceMetricsRef = useRef<{ pitchHz: number | null; voicedFrames: number }>({ pitchHz: null, voicedFrames: 0 });
  const startedAt = useRef(0);
  const noSpeechTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (noSpeechTimer.current) { clearTimeout(noSpeechTimer.current); noSpeechTimer.current = null; }
    if (silenceTimer.current) { clearTimeout(silenceTimer.current); silenceTimer.current = null; }
    if (restartTimer.current) { clearTimeout(restartTimer.current); restartTimer.current = null; }
  }, []);

  const finish = useCallback((text: string | null) => {
    if (!activeRef.current) return;
    activeRef.current = false;
    clearTimers();
    const { pitchHz, voicedFrames } = voiceMetricsRef.current;
    const voiceCheck = classifyVoicePitch(pitchHz, voicedFrames);
    void LiveSpeech?.cancel().catch(() => {});
    setMicPhase('idle');
    setLevel(-60);
    const cleaned = text?.trim() || null;
    logger.info('voice', 'live speech done', {
      chars: cleaned?.length ?? 0,
      pitchHz: voiceCheck.pitchHz,
      voicedFrames: voiceCheck.voicedFrames,
      profile: voiceCheck.profile,
    });
    optsRef.current.onFinal(cleaned, voiceCheck);
  }, [clearTimers, setMicPhase]);

  const cancel = useCallback(() => {
    activeRef.current = false;
    clearTimers();
    voiceMetricsRef.current = { pitchHz: null, voicedFrames: 0 };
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
    committedText.current = '';
    voiceMetricsRef.current = { pitchHz: null, voicedFrames: 0 };
    startedAt.current = Date.now();
    activeRef.current = true;
    clearTimers();

    if (!optsRef.current.manualStop) {
      const waitMs = overrideNoSpeechMs ?? optsRef.current.noSpeechMs ?? ENDPOINT_DEFAULTS.noSpeechMs;
      noSpeechTimer.current = setTimeout(() => {
        if (activeRef.current && !latestText.current) {
          finish(null);
        }
      }, waitMs);
    }

    try {
      setMicPhase('listening');
      await LiveSpeech.start(optsRef.current.locale, optsRef.current.analyzeVoice ?? false);
    } catch (e) {
      logger.warn('voice', 'live speech start failed', { error: String(e) });
      cancel();
    }
  }, [cancel, clearTimers, finish, setMicPhase]);

  useEffect(() => {
    if (!hasLiveSpeech || !LiveSpeech) return;
    const scheduleManualRestart = () => {
      if (!activeRef.current || !optsRef.current.manualStop) return;
      if (restartTimer.current) clearTimeout(restartTimer.current);
      restartTimer.current = setTimeout(() => {
        restartTimer.current = null;
        if (!activeRef.current) return;
        void LiveSpeech?.start(optsRef.current.locale, optsRef.current.analyzeVoice ?? false).catch(() => {});
      }, 250);
    };
    const s1 = LiveSpeech.addListener('onPartial', ({ text }) => {
      if (!activeRef.current || !text) return;
      const combined = optsRef.current.manualStop && committedText.current
        ? `${committedText.current} ${text}`.trim()
        : text;
      latestText.current = combined;
      optsRef.current.onPartial(combined);
      if (optsRef.current.manualStop) return;
      if (noSpeechTimer.current) { clearTimeout(noSpeechTimer.current); noSpeechTimer.current = null; }
      if (silenceTimer.current) clearTimeout(silenceTimer.current);
      const silenceMs = optsRef.current.silenceMs ?? ENDPOINT_DEFAULTS.silenceMs;
      silenceTimer.current = setTimeout(() => {
        if (activeRef.current) finish(latestText.current);
      }, silenceMs);
    });
    const s2 = LiveSpeech.addListener('onResult', ({ text }) => {
      if (!activeRef.current) return;
      if (optsRef.current.manualStop) {
        const piece = text?.trim();
        if (piece) {
          committedText.current = committedText.current ? `${committedText.current} ${piece}` : piece;
          latestText.current = committedText.current;
          optsRef.current.onPartial(committedText.current);
        } else if (latestText.current) {
          committedText.current = latestText.current;
        }
        // Keep listening continuously until the user taps the mic button to stop.
        scheduleManualRestart();
        return;
      }
      const finalTxt = text?.trim() || latestText.current;
      if (finalTxt) {
        optsRef.current.onPartial(finalTxt);
        finish(finalTxt);
      } else {
        // Android returned empty result early: keep listening if we still have time in the 10s window
        const waitMs = optsRef.current.noSpeechMs ?? ENDPOINT_DEFAULTS.noSpeechMs;
        if (Date.now() - startedAt.current < waitMs - 800) {
          void LiveSpeech?.start(optsRef.current.locale, optsRef.current.analyzeVoice ?? false).catch(() => {});
        } else {
          finish(null);
        }
      }
    });
    const s3 = LiveSpeech.addListener('onVolume', ({ db }) => {
      if (activeRef.current) setLevel(db);
    });
    const s4 = LiveSpeech.addListener('onVoiceProfile', ({ pitchHz, voicedFrames }) => {
      if (activeRef.current) {
        voiceMetricsRef.current = { pitchHz, voicedFrames };
      }
    });
    const s5 = LiveSpeech.addListener('onError', ({ code }) => {
      if (!activeRef.current) return;
      if (optsRef.current.manualStop) {
        // In manualStop mode, never auto-close the mic on SpeechRecognizer timeouts/disconnects;
        // only abort if recognition is unavailable (-1) or mic permission was revoked (9).
        if (code === -1 || code === 9) {
          finish(latestText.current || null);
          return;
        }
        if (latestText.current) committedText.current = latestText.current;
        scheduleManualRestart();
        return;
      }
      // If we already captured partial words, finalize with them.
      if (latestText.current) {
        finish(latestText.current);
        return;
      }
      // Android SpeechRecognizer times out early (code 6/7) before our 10s window: restart seamlessly.
      const waitMs = optsRef.current.noSpeechMs ?? ENDPOINT_DEFAULTS.noSpeechMs;
      if ((code === 6 || code === 7) && Date.now() - startedAt.current < waitMs - 800) {
        void LiveSpeech?.start(optsRef.current.locale, optsRef.current.analyzeVoice ?? false).catch(() => {});
      } else {
        finish(null);
      }
    });
    return () => {
      s1.remove(); s2.remove(); s3.remove(); s4.remove(); s5.remove();
      cancel();
    };
  }, [cancel, finish]);

  return { start, cancel, phase, level };
}
