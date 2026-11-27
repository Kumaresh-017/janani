import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Dimensions, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getLanguage, t } from '@/i18n';
import { colors, fontSize, MIN_TOUCH_TARGET, radius, spacing } from '@/theme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

type Step = {
  titleKey:
    | 'greeting.step1.title'
    | 'greeting.step2.title'
    | 'greeting.step3.title'
    | 'greeting.step4.title';
  bodyKey:
    'greeting.step1.body' | 'greeting.step2.body' | 'greeting.step3.body' | 'greeting.step4.body';
  emoji: string;
  accentColor: string;
};

const STEPS: Step[] = [
  {
    titleKey: 'greeting.step1.title',
    bodyKey: 'greeting.step1.body',
    emoji: '🙏',
    accentColor: colors.agent,
  },
  {
    titleKey: 'greeting.step2.title',
    bodyKey: 'greeting.step2.body',
    emoji: '🎙️',
    accentColor: colors.talk,
  },
  {
    titleKey: 'greeting.step3.title',
    bodyKey: 'greeting.step3.body',
    emoji: '🆘',
    accentColor: colors.sos,
  },
  {
    titleKey: 'greeting.step4.title',
    bodyKey: 'greeting.step4.body',
    emoji: '👂',
    accentColor: colors.gold,
  },
];

type ScrollViewRef = React.ElementRef<typeof ScrollView>;

export default function GreetingScreen() {
  const lang = getLanguage();
  const [step, setStep] = useState(0);
  const scrollRef = useRef<ScrollViewRef>(null);

  function goToStep(next: number) {
    setStep(next);
    scrollRef.current?.scrollTo({ x: next * SCREEN_WIDTH, animated: true });
  }

  function handleNext() {
    if (step < STEPS.length - 1) {
      goToStep(step + 1);
    } else {
      router.replace('/');
    }
  }

  function handleSkip() {
    router.replace('/');
  }

  const isLast = step === STEPS.length - 1;
  const current = STEPS[step];

  return (
    <SafeAreaView style={styles.safe}>
      {/* Skip button */}
      <View style={styles.topRow}>
        <Pressable onPress={handleSkip} style={styles.skipBtn}>
          <Text style={styles.skipText}>{t('greeting.skip', undefined, lang)}</Text>
        </Pressable>
      </View>

      {/* Slide pages */}
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}
        style={styles.pager}>
        {STEPS.map((s, idx) => (
          <View key={idx} style={styles.page}>
            {/* Agent avatar */}
            <View style={[styles.avatarRing, { borderColor: s.accentColor }]}>
              <View style={[styles.avatarInner, { backgroundColor: s.accentColor + '22' }]}>
                <Text style={styles.avatarEmoji}>{s.emoji}</Text>
              </View>
            </View>

            {/* Text */}
            <Text style={[styles.stepTitle, { color: s.accentColor }]}>
              {t(s.titleKey, undefined, lang)}
            </Text>
            <Text style={styles.stepBody}>{t(s.bodyKey, undefined, lang)}</Text>
          </View>
        ))}
      </ScrollView>

      {/* Dot indicators */}
      <View style={styles.dots}>
        {STEPS.map((_, idx) => (
          <Pressable key={idx} onPress={() => goToStep(idx)} style={styles.dotHit}>
            <View
              style={[
                styles.dot,
                idx === step ? { backgroundColor: current.accentColor, width: 24 } : null,
              ]}
            />
          </Pressable>
        ))}
      </View>

      {/* CTA */}
      <View style={styles.ctaRow}>
        <Pressable
          onPress={handleNext}
          style={({ pressed }) => [
            styles.ctaBtn,
            { backgroundColor: current.accentColor },
            pressed && styles.ctaBtnPressed,
          ]}>
          <Text style={styles.ctaText}>{isLast ? t('greeting.cta', undefined, lang) : '→'}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  skipBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  skipText: { fontSize: fontSize.body, color: colors.textMuted },
  pager: { flex: 1 },
  page: {
    width: SCREEN_WIDTH,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.lg,
  },
  avatarRing: {
    width: 160,
    height: 160,
    borderRadius: radius.full,
    borderWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  avatarInner: {
    width: 136,
    height: 136,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarEmoji: { fontSize: 72 },
  stepTitle: {
    fontSize: fontSize.title,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 38,
  },
  stepBody: {
    fontSize: fontSize.label,
    color: colors.text,
    textAlign: 'center',
    lineHeight: 34,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  dotHit: { padding: spacing.sm },
  dot: {
    width: 10,
    height: 10,
    borderRadius: radius.full,
    backgroundColor: colors.border,
  },
  ctaRow: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  ctaBtn: {
    borderRadius: radius.lg,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
    elevation: 4,
  },
  ctaBtnPressed: { opacity: 0.85 },
  ctaText: {
    fontSize: fontSize.label,
    fontWeight: '800',
    color: colors.onAccent,
    letterSpacing: 0.5,
  },
});
