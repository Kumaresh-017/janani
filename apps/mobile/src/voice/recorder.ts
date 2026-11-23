import {
  type AudioStreamBuffer,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioStream,
} from 'expo-audio';
import { useEffect, useRef, useState } from 'react';

import { createSilenceDetector, rms, type SilenceDetector } from './silence';
import { chunksToWavBase64, TARGET_SAMPLE_RATE } from './wav';

export type StopReason = 'manual' | 'silence' | 'max-length';

export type Recording = {
  /** Base64 16 kHz mono 16-bit WAV. */
  wavBase64: string;
  durationMs: number;
  /** Sample rate the hardware actually delivered (resampled to 16 kHz if different). */
  capturedSampleRate: number;
  heardSpeech: boolean;
  reason: StopReason;
};

export type RecorderState = 'idle' | 'recording';

type Session = {
  chunks: Int16Array[];
  sampleRate: number;
  channels: number;
  durationMs: number;
  detector: SilenceDetector;
};

/**
 * Microphone capture as 16 kHz mono PCM via expo-audio's `useAudioStream`.
 * Stops itself after 6 s without speech (or 60 s total) and reports through `onAutoStop`.
 */
export function useRecorder(onAutoStop?: (recording: Recording) => void) {
  const [state, setState] = useState<RecorderState>('idle');
  const [level, setLevel] = useState(0);
  const session = useRef<Session | null>(null);
  const autoStopRef = useRef(onAutoStop);
  useEffect(() => {
    autoStopRef.current = onAutoStop;
  }, [onAutoStop]);

  const handleBuffer = (buffer: AudioStreamBuffer) => {
    const current = session.current;
    if (!current) return;
    // Copy: the native side may reuse the underlying buffer.
    const chunk = new Int16Array(buffer.data.slice(0));
    current.chunks.push(chunk);
    current.sampleRate = buffer.sampleRate;
    current.channels = buffer.channels;
    const chunkMs = (chunk.length / buffer.channels / buffer.sampleRate) * 1000;
    current.durationMs += chunkMs;
    const chunkLevel = rms(chunk);
    setLevel(chunkLevel);
    const decision = current.detector.push(chunkLevel, chunkMs);
    if (decision !== 'continue') {
      const recording = finish(decision);
      if (recording) autoStopRef.current?.(recording);
    }
  };

  const { stream } = useAudioStream({
    sampleRate: TARGET_SAMPLE_RATE,
    channels: 1,
    encoding: 'int16',
    onBuffer: handleBuffer,
  });

  function finish(reason: StopReason): Recording | null {
    const current = session.current;
    if (!current) return null;
    session.current = null;
    stream.stop();
    setState('idle');
    setLevel(0);
    return {
      wavBase64: chunksToWavBase64(current.chunks, current.sampleRate, current.channels),
      durationMs: Math.round(current.durationMs),
      capturedSampleRate: current.sampleRate,
      heardSpeech: current.detector.heardSpeech,
      reason,
    };
  }

  async function start(): Promise<void> {
    if (session.current) return;
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) throw new Error('microphone_permission_denied');
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    session.current = {
      chunks: [],
      sampleRate: TARGET_SAMPLE_RATE,
      channels: 1,
      durationMs: 0,
      detector: createSilenceDetector(),
    };
    setState('recording');
    try {
      await stream.start();
    } catch (error) {
      session.current = null;
      setState('idle');
      throw error;
    }
  }

  /** Stop and return the recording, or null if nothing was recording. */
  function stop(): Recording | null {
    return finish('manual');
  }

  return { state, level, start, stop };
}
