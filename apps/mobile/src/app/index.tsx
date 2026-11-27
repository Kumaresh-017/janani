import { Link, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, useAnimatedValue } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { t } from '@/i18n';
import { loadProfile } from '@/lib/profile';
import { colors, fontSize, MIN_TOUCH_TARGET, spacing } from '@/theme';
import { transcribe } from '@/voice/api';
import { useRecorder } from '@/voice/recorder';
import { useWakeWord } from '@/voice/wakeWord';

type HomeState = 'idle' | 'recording' | 'transcribing';

export default function HomeScreen() {
  const [appState, setAppState] = useState<HomeState>('idle');
  const [liveTranscript, setLiveTranscript] = useState('');
  const pulseAnim = useAnimatedValue(1);

  useEffect(() => {
    void (async () => {
      const profile = await loadProfile();
      if (!profile) router.replace('/onboarding/register');
    })();
  }, []);

  useEffect(() => {
    if (appState === 'recording') {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.15, duration: 600, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
        ]),
      );
      loop.start();
      return () => loop.stop();
    } else {
      Animated.timing(pulseAnim, { toValue: 1, duration: 150, useNativeDriver: true }).start();
    }
  }, [appState, pulseAnim]);

  const { start, stop } = useRecorder();

  async function handleTalkPress() {
    if (appState !== 'idle') return;
    setLiveTranscript('');
    setAppState('recording');
    try {
      await start();
    } catch {
      setAppState('idle');
    }
  }

  async function handleTalkRelease() {
    if (appState !== 'recording') return;
    const recording = stop();
    if (!recording) {
      setAppState('idle');
      return;
    }
    setAppState('transcribing');
    try {
      const result = await transcribe(recording.wavBase64, 'as');
      setLiveTranscript(result.text);
    } catch {
      setLiveTranscript('');
    } finally {
      setAppState('idle');
    }
  }

  useWakeWord(() => {
    if (appState === 'idle') void handleTalkPress();
  });

  function handleSOS() {
    // Phase 7: wire up SOS flow
  }

  const isRecording = appState === 'recording';
  const isTranscribing = appState === 'transcribing';

  return (
    <SafeAreaView style={styles.container}>
      {/* SOS — top-right corner */}
      <Pressable
        onPress={handleSOS}
        accessibilityRole="button"
        accessibilityLabel={t('home.sos')}
        accessibilityHint={t('home.sosHint')}
        style={({ pressed }) => [styles.sosBtn, pressed && styles.sosBtnPressed]}>
        <Text style={styles.sosLabel}>{t('home.sos')}</Text>
      </Pressable>

      <Text style={styles.title}>{t('app.name')}</Text>

      {/* Live transcript */}
      <View style={styles.transcriptBox}>
        {isRecording && <Text style={styles.transcriptStatus}>{t('home.listening')}</Text>}
        {isTranscribing && <Text style={styles.transcriptStatus}>{t('home.transcribing')}</Text>}
        {liveTranscript ? <Text style={styles.transcriptText}>{liveTranscript}</Text> : null}
      </View>

      {/* Talk button */}
      <View style={styles.talkArea}>
        <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
          <Pressable
            onPressIn={handleTalkPress}
            onPressOut={handleTalkRelease}
            accessibilityRole="button"
            accessibilityLabel={t('home.talk')}
            accessibilityHint={t('home.talkHint')}
            style={({ pressed }) => [
              styles.talkBtn,
              (isRecording || pressed) && styles.talkBtnActive,
            ]}>
            <Text style={styles.talkLabel}>{t('home.talk')}</Text>
          </Pressable>
        </Animated.View>
        <Text style={styles.talkHint}>{t('home.talkHint')}</Text>
      </View>

      {__DEV__ && (
        <Link href="/debug/voice" style={styles.devLink}>
          {t('debug.voice.link')}
        </Link>
      )}
    </SafeAreaView>
  );
}

const TALK_SIZE = 200;
const SOS_SIZE = 64;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xl,
  },
  sosBtn: {
    position: 'absolute',
    top: spacing.xl,
    right: spacing.md,
    width: SOS_SIZE,
    height: SOS_SIZE,
    borderRadius: SOS_SIZE / 2,
    backgroundColor: colors.sos,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    zIndex: 10,
  },
  sosBtnPressed: { backgroundColor: colors.sosPressed },
  sosLabel: {
    color: colors.onAccent,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  title: {
    color: colors.text,
    fontSize: fontSize.title,
    fontWeight: '700',
    alignSelf: 'center',
    marginTop: spacing.sm,
  },
  transcriptBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  transcriptStatus: {
    fontSize: fontSize.body,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  transcriptText: {
    fontSize: fontSize.label,
    color: colors.text,
    textAlign: 'center',
    lineHeight: 32,
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.md,
    overflow: 'hidden',
  },
  talkArea: {
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  talkBtn: {
    width: TALK_SIZE,
    height: TALK_SIZE,
    borderRadius: TALK_SIZE / 2,
    backgroundColor: colors.talk,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
  },
  talkBtnActive: { backgroundColor: colors.talkPressed },
  talkLabel: {
    color: colors.onAccent,
    fontSize: fontSize.button,
    fontWeight: '700',
  },
  talkHint: {
    color: colors.textMuted,
    fontSize: fontSize.body,
    textAlign: 'center',
  },
  devLink: {
    alignSelf: 'center',
    padding: spacing.md,
    color: colors.textMuted,
    fontSize: fontSize.body,
    textDecorationLine: 'underline',
  },
});
