// Temporary Phase 1 debug screen: hold to talk → transcript → spoken back. Remove in Phase 9.
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LANGUAGES, type Language, getLanguage, setLanguage, t } from '@/i18n';
import { colors, fontSize, MIN_TOUCH_TARGET, spacing } from '@/theme';
import { canSpeak, synthesize, transcribe } from '@/voice/api';
import { playBase64Wav } from '@/voice/player';
import { type Recording, useRecorder } from '@/voice/recorder';

type Timings = {
  recordMs?: number;
  sttMs?: number;
  sttServerMs?: number;
  ttsMs?: number;
  ttsServerMs?: number;
  playMs?: number;
};

type Status = 'idle' | 'working';

export default function VoiceDebugScreen() {
  const [language, setLang] = useState<Language>(getLanguage());
  const [status, setStatus] = useState<Status>('idle');
  const [transcript, setTranscript] = useState<string | null>(null);
  const [stopReason, setStopReason] = useState<string | null>(null);
  const [timings, setTimings] = useState<Timings>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function chooseLanguage(next: Language) {
    setLanguage(next);
    setLang(next);
  }

  async function onPressIn() {
    if (status === 'working') return;
    setError(null);
    setNotice(null);
    setTranscript(null);
    setStopReason(null);
    setTimings({});
    try {
      await recorder.start();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message === 'microphone_permission_denied' ? t('voice.micDenied') : message);
    }
  }

  function onPressOut() {
    const recording = recorder.stop();
    if (recording) void runPipeline(recording);
  }

  async function runPipeline(recording: Recording) {
    setStatus('working');
    setStopReason(recording.reason);
    const next: Timings = { recordMs: recording.durationMs };
    setTimings({ ...next });
    try {
      if (!recording.heardSpeech) {
        setTranscript(t('debug.voice.noSpeech'));
        return;
      }
      const stt = await transcribe(recording.wavBase64, language);
      next.sttMs = stt.roundTripMs;
      next.sttServerMs = stt.latencyMs;
      setTimings({ ...next });
      setTranscript(stt.text);
      if (!stt.text.trim()) return;
      if (!canSpeak(language)) {
        setNotice(t('voice.cannotSpeak'));
        return;
      }

      const tts = await synthesize(stt.text, language);
      next.ttsMs = tts.roundTripMs;
      next.ttsServerMs = tts.latencyMs;
      setTimings({ ...next });

      const playStarted = Date.now();
      await playBase64Wav(tts.audioBase64);
      next.playMs = Date.now() - playStarted;
      setTimings({ ...next });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStatus('idle');
    }
  }

  const recorder = useRecorder((recording) => void runPipeline(recording));

  const recording = recorder.state === 'recording';
  const buttonLabel = recording
    ? t('debug.voice.listening')
    : status === 'working'
      ? t('debug.voice.working')
      : t('debug.voice.hold');

  return (
    <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: true, title: t('debug.voice.title') }} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.label}>{t('debug.voice.language')}</Text>
        <View style={styles.row}>
          {LANGUAGES.map((code) => (
            <Pressable
              key={code}
              accessibilityRole="button"
              accessibilityState={{ selected: code === language }}
              onPress={() => chooseLanguage(code)}
              style={[styles.chip, code === language && styles.chipSelected]}>
              <Text style={[styles.chipText, code === language && styles.chipTextSelected]}>
                {code}
              </Text>
            </Pressable>
          ))}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('debug.voice.hold')}
          disabled={status === 'working'}
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          style={[styles.talk, recording && styles.talkActive]}>
          <Text style={styles.talkText}>{buttonLabel}</Text>
        </Pressable>
        <View style={styles.meter}>
          <View style={[styles.meterFill, { width: `${Math.min(recorder.level * 400, 100)}%` }]} />
        </View>

        {stopReason && (
          <Text style={styles.muted}>{t('debug.voice.stopReason', { reason: stopReason })}</Text>
        )}

        <Text style={styles.label}>{t('debug.voice.transcript')}</Text>
        <Text style={styles.transcript} selectable>
          {transcript ?? '—'}
        </Text>

        <Text style={styles.label}>{t('debug.voice.latency')}</Text>
        <TimingRow label={t('debug.voice.step.record')} ms={timings.recordMs} />
        <TimingRow
          label={t('debug.voice.step.stt')}
          ms={timings.sttMs}
          serverMs={timings.sttServerMs}
        />
        <TimingRow
          label={t('debug.voice.step.tts')}
          ms={timings.ttsMs}
          serverMs={timings.ttsServerMs}
        />
        <TimingRow label={t('debug.voice.step.play')} ms={timings.playMs} />

        {notice && <Text style={styles.muted}>{notice}</Text>}

        {error && (
          <Text style={styles.error} selectable>
            {t('debug.voice.error', { message: error })}
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function TimingRow({ label, ms, serverMs }: { label: string; ms?: number; serverMs?: number }) {
  return (
    <View style={styles.timingRow}>
      <Text style={styles.body}>{label}</Text>
      <Text style={styles.body}>
        {ms === undefined ? '—' : `${ms} ms`}
        {serverMs !== undefined ? ` (${t('debug.voice.server')} ${serverMs} ms)` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, gap: spacing.md },
  label: { color: colors.text, fontSize: fontSize.label, fontWeight: '700' },
  body: { color: colors.text, fontSize: fontSize.body },
  muted: { color: colors.textMuted, fontSize: fontSize.body },
  row: { flexDirection: 'row', gap: spacing.sm },
  chip: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md,
    borderRadius: MIN_TOUCH_TARGET / 2,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: colors.talk },
  chipText: { color: colors.text, fontSize: fontSize.label, fontWeight: '700' },
  chipTextSelected: { color: colors.onAccent },
  talk: {
    minHeight: 160,
    borderRadius: spacing.xl,
    backgroundColor: colors.talk,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
  },
  talkActive: { backgroundColor: colors.talkPressed },
  talkText: {
    color: colors.onAccent,
    fontSize: fontSize.label,
    fontWeight: '700',
    textAlign: 'center',
  },
  meter: { height: 12, borderRadius: 6, backgroundColor: colors.surface, overflow: 'hidden' },
  meterFill: { height: '100%', backgroundColor: colors.talk },
  transcript: {
    color: colors.text,
    fontSize: fontSize.title,
    backgroundColor: colors.surface,
    borderRadius: spacing.md,
    padding: spacing.md,
  },
  timingRow: { flexDirection: 'row', justifyContent: 'space-between' },
  error: { color: colors.sos, fontSize: fontSize.body },
});
