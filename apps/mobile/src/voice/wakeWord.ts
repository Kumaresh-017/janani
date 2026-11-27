import {
  type AudioStreamBuffer,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioStream,
} from 'expo-audio';
import { useEffect, useRef } from 'react';

import { transcribe } from './api';
import { chunksToWavBase64, TARGET_SAMPLE_RATE } from './wav';

/** RMS threshold: only run STT when the user has spoken above ambient noise. */
const SPEECH_RMS_THRESHOLD = 0.025;
/** Accumulate this many ms before attempting a wake-word check. */
const CHUNK_DURATION_MS = 2500;
/** How long (ms) to wait after a failed check before trying again. */
const COOLDOWN_MS = 1000;

/**
 * Always-on background listener that calls `onWake` when the user says "Janani".
 * Listens in short bursts, sends audio to STT, and checks the transcript.
 * Returns a stop function; call it in a cleanup effect.
 */
export function useWakeWord(onWake: () => void, enabled = true) {
  const chunksRef = useRef<Int16Array[]>([]);
  const durationRef = useRef(0);
  const listeningRef = useRef(false);
  const coolingRef = useRef(false);
  const onWakeRef = useRef(onWake);
  useEffect(() => {
    onWakeRef.current = onWake;
  }, [onWake]);

  const handleBuffer = (buffer: AudioStreamBuffer) => {
    if (!listeningRef.current || coolingRef.current) return;
    // Simple RMS: skip obviously silent frames to save battery.
    const samples = new Int16Array(buffer.data);
    let sum = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i] / 32768;
      sum += s * s;
    }
    const level = Math.sqrt(sum / samples.length);
    if (level < SPEECH_RMS_THRESHOLD) return;

    chunksRef.current.push(new Int16Array(buffer.data.slice(0)));
    const chunkMs = (samples.length / buffer.channels / buffer.sampleRate) * 1000;
    durationRef.current += chunkMs;

    if (durationRef.current >= CHUNK_DURATION_MS) {
      const chunks = chunksRef.current.splice(0);
      durationRef.current = 0;
      coolingRef.current = true;
      void checkWakeWord(chunks, buffer.sampleRate, buffer.channels as number);
    }
  };

  const { stream } = useAudioStream({
    sampleRate: TARGET_SAMPLE_RATE,
    channels: 1,
    encoding: 'int16',
    onBuffer: handleBuffer,
  });

  async function checkWakeWord(chunks: Int16Array[], sampleRate: number, channels: number) {
    try {
      const wavBase64 = chunksToWavBase64(chunks, sampleRate, channels);
      const result = await transcribe(wavBase64, 'as', ['Janani', 'জানানি', 'ஜனனி']);
      const lower = result.text.toLowerCase();
      if (lower.includes('janani') || lower.includes('জানানি') || lower.includes('ஜனனி')) {
        onWakeRef.current();
      }
    } catch {
      // Network unavailable; silently continue.
    } finally {
      await new Promise<void>((r) => setTimeout(r, COOLDOWN_MS));
      coolingRef.current = false;
    }
  }

  useEffect(() => {
    if (!enabled) return;
    void (async () => {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) return;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      listeningRef.current = true;
      await stream.start();
    })();
    return () => {
      listeningRef.current = false;
      stream.stop();
    };
  }, [enabled, stream]);
}
