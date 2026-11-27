import { Link, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, useAnimatedValue } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { resolveLanguage, setLanguage, t } from '@/i18n';
import { loadProfile, saveProfile } from '@/lib/profile';
import { colors, fontSize, MIN_TOUCH_TARGET, radius, spacing } from '@/theme';
import { transcribe } from '@/voice/api';
import { useRecorder } from '@/voice/recorder';
import { useWakeWord } from '@/voice/wakeWord';

type HomeState = 'idle' | 'recording' | 'transcribing';

export default function HomeScreen() {
  const [appState, setAppState] = useState<HomeState>('idle');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [motherName, setMotherName] = useState('');
  const pulseAnim = useAnimatedValue(1);

  useEffect(() => {
    void (async () => {
      const profile = await loadProfile();
      if (!profile) {
        router.replace('/onboarding/register');
        return;
      }
      setLanguage(resolveLanguage(profile.language));
      setMotherName(profile.name.split(' ')[0]);
      if (!profile.greetingSeen) {
        await saveProfile({ ...profile, greetingSeen: true });
        router.replace('/onboarding/greeting');
      }
    })();
  }, []);

  useEffect(() => {
    if (appState === 'recording') {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.12, duration: 700, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 700, useNativeDriver: true }),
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
      {/* SOS — top-right corner, always visible */}
      <Pressable
        onPress={handleSOS}
        accessibilityRole="button"
        accessibilityLabel={t('home.sos')}
        accessibilityHint={t('home.sosHint')}
        style={({ pressed }) => [styles.sosBtn, pressed && styles.sosBtnPressed]}>
        <Text style={styles.sosLabel}>{t('home.sos')}</Text>
      </Pressable>

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.appName}>{t('app.name')}</Text>
        {motherName ? (
          <Text style={styles.greeting}>{t('home.greeting', { name: motherName })}</Text>
        ) : null}
      </View>

      {/* Live transcript area */}
      <View style={styles.transcriptBox}>
        {isRecording && (
          <View style={styles.statusChip}>
            <Text style={styles.statusText}>{t('home.listening')}</Text>
          </View>
        )}
        {isTranscribing && (
          <View style={[styles.statusChip, styles.statusChipAlt]}>
            <Text style={styles.statusText}>{t('home.transcribing')}</Text>
          </View>
        )}
        {liveTranscript ? (
          <View style={styles.transcriptCard}>
            <Text style={styles.transcriptText}>{liveTranscript}</Text>
          </View>
        ) : null}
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
            <Text style={styles.talkEmoji}>{isRecording ? '🎙️' : '🗣️'}</Text>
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

const TALK_SIZE = 196;
const SOS_SIZE = 68;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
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
    elevation: 8,
    zIndex: 20,
    // Sindoor-red glow
    shadowColor: colors.sos,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
  },
  sosBtnPressed: { backgroundColor: colors.sosPressed, elevation: 4 },
  sosLabel: {
    color: colors.onAccent,
    fontSize: fontSize.body,
    fontWeight: '800',
    letterSpacing: 1,
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    backgroundColor: colors.talk,
    borderBottomLeftRadius: radius.lg,
    borderBottomRightRadius: radius.lg,
    // Leave space for SOS button
    paddingRight: SOS_SIZE + spacing.lg,
    elevation: 4,
  },
  appName: {
    color: colors.onAccent,
    fontSize: fontSize.title,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  greeting: {
    color: colors.onAccent,
    fontSize: fontSize.body,
    marginTop: spacing.xs,
    opacity: 0.9,
  },
  transcriptBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
    gap: spacing.md,
  },
  statusChip: {
    backgroundColor: colors.talkLight,
    borderRadius: radius.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderWidth: 1.5,
    borderColor: colors.talk,
  },
  statusChipAlt: {
    backgroundColor: colors.agentLight,
    borderColor: colors.agent,
  },
  statusText: {
    fontSize: fontSize.body,
    color: colors.talk,
    fontWeight: '600',
    fontStyle: 'italic',
  },
  transcriptCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
    width: '100%',
    elevation: 2,
  },
  transcriptText: {
    fontSize: fontSize.label,
    color: colors.text,
    textAlign: 'center',
    lineHeight: 34,
  },
  talkArea: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  talkBtn: {
    width: TALK_SIZE,
    height: TALK_SIZE,
    borderRadius: TALK_SIZE / 2,
    backgroundColor: colors.talk,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    gap: spacing.xs,
    // Saffron glow
    shadowColor: colors.talk,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
  },
  talkBtnActive: { backgroundColor: colors.talkPressed },
  talkEmoji: { fontSize: 48 },
  talkLabel: {
    color: colors.onAccent,
    fontSize: fontSize.button,
    fontWeight: '800',
  },
  talkHint: {
    color: colors.textMuted,
    fontSize: fontSize.body,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  devLink: {
    alignSelf: 'center',
    padding: spacing.md,
    color: colors.textMuted,
    fontSize: fontSize.small,
    textDecorationLine: 'underline',
    marginBottom: spacing.md,
  },
});
