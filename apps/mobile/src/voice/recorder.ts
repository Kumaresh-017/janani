import { makeEndpointer, type EndpointState } from '@janani/shared';
import {
  AudioQuality, IOSOutputFormat, requestRecordingPermissionsAsync, setAudioModeAsync,
  useAudioRecorder, useAudioRecorderState, type RecordingOptions,
} from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';

import { logger } from '@/lib/log';
import { playbackModeChanged, stopSpeaking } from './player';

/** m4a (AAC), mono, 16 kHz: small uploads, and what Sarvam STT expects for speech. */
export const VOICE_RECORDING: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16_000,
  numberOfChannels: 1,
  bitRate: 32_000,
  isMeteringEnabled: true,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: {
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.MEDIUM,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: { mimeType: 'audio/webm', bitsPerSecond: 32_000 },
};

export type Recording = { uri: string; durationMs: number; reason: Exclude<EndpointState, 'listening'> | 'tapped' };
export type MicPhase = 'idle' | 'starting' | 'listening' | 'denied';

/**
 * The mic: tap once to talk, it stops by itself (1.2 s after she stops, 15 s at most).
 * Tapping again while listening stops it early. `onRecorded` gets the clip, or nothing if
 * she said nothing (reason 'nothing': the screen replays the question).
 */
export function useVoiceRecorder(onRecorded: (r: Recording | null) => void) {
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const state = useAudioRecorderState(recorder, 100);
  const [phase, setPhase] = useState<MicPhase>('idle');
  const phaseRef = useRef<MicPhase>('idle');
  const setMicPhase = useCallback((p: MicPhase) => { phaseRef.current = p; setPhase(p); }, []);
  const endpointer = useRef(makeEndpointer());
  const finishing = useRef(false);
  const cb = useRef(onRecorded);
  cb.current = onRecorded;

  const finish = useCallback(async (reason: Recording['reason']) => {
    if (finishing.current) return;
    finishing.current = true;
    try {
      await recorder.stop();
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      playbackModeChanged();
      setMicPhase('idle');
      finishing.current = false;
    }
    const status = recorder.getStatus();
    const uri = recorder.uri;
    logger.info('voice', `mic stopped: ${reason}`, { ms: status.durationMillis });
    cb.current(uri && reason !== 'nothing' ? { uri, durationMs: status.durationMillis, reason } : null);
  }, [recorder]);

  const start = useCallback(async () => {
    if (phaseRef.current === 'listening') return finish('tapped');
    if (phaseRef.current === 'starting') return;
    setMicPhase('starting');
    stopSpeaking();
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      logger.warn('voice', 'microphone permission denied');
      setMicPhase('denied');
      return;
    }
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      playbackModeChanged();
      await recorder.prepareToRecordAsync();
      endpointer.current = makeEndpointer();
      recorder.record();
      setMicPhase('listening');
      logger.info('voice', 'mic listening');
    } catch (e) {
      // Audio session busy / hardware unavailable: never leave the mic stuck in 'starting'.
      logger.warn('voice', 'mic start failed', { error: String(e) });
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      playbackModeChanged();
      setMicPhase('idle');
    }
  }, [recorder, finish, setMicPhase]);

  useEffect(() => {
    if (phase !== 'listening' || !state.isRecording) return;
    const s = endpointer.current.update(state.durationMillis, state.metering);
    if (s !== 'listening') void finish(s);
  }, [phase, state.isRecording, state.durationMillis, state.metering, finish]);

  return { start, phase, level: state.metering, elapsedMs: state.durationMillis };
}
