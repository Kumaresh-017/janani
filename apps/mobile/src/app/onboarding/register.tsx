import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useAnimatedValue,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  getLanguage,
  resolveLanguage,
  setLanguage,
  t,
  type DisplayLanguage,
  type Language,
} from '@/i18n';
import { languageFromRegion, nearbyLanguagesForRegion } from '@/lib/locationLanguage';
import { saveProfile } from '@/lib/profile';
import { colors, fontSize, MIN_TOUCH_TARGET, radius, spacing } from '@/theme';
import { canSpeak, synthesize } from '@/voice/api';
import { playBase64Wav } from '@/voice/player';

// ─── Language metadata ───────────────────────────────────────────────────────

type LangMeta = { label: string; nativeLabel: string };

const LANG_META: Record<DisplayLanguage, LangMeta> = {
  ta: { label: 'Tamil', nativeLabel: 'தமிழ்' },
  as: { label: 'Assamese', nativeLabel: 'অসমীয়া' },
  hi: { label: 'Hindi', nativeLabel: 'हिन्दी' },
  en: { label: 'English', nativeLabel: 'English' },
  te: { label: 'Telugu', nativeLabel: 'తెలుగు' },
  ml: { label: 'Malayalam', nativeLabel: 'മലയാളം' },
  bn: { label: 'Bengali', nativeLabel: 'বাংলা' },
  kn: { label: 'Kannada', nativeLabel: 'ಕನ್ನಡ' },
  mr: { label: 'Marathi', nativeLabel: 'मराठी' },
  gu: { label: 'Gujarati', nativeLabel: 'ગુજરાતી' },
  or: { label: 'Odia', nativeLabel: 'ଓଡ଼ିଆ' },
  other: { label: 'Other', nativeLabel: 'Other' },
};

// ─── Location helpers ─────────────────────────────────────────────────────────

type LocationResult = { region: string | null } | null;

async function fetchLocation(): Promise<LocationResult> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') return null;
  const locationP = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
  const timeoutP = new Promise<null>((r) => setTimeout(() => r(null), 10_000));
  const coords = await Promise.race([locationP, timeoutP]);
  if (!coords) return null;
  const places = await Location.reverseGeocodeAsync(coords.coords).catch(() => []);
  return { region: places[0]?.region ?? null };
}

// ─── TTS helper ───────────────────────────────────────────────────────────────

async function speakIfPossible(text: string, language: Language): Promise<void> {
  if (!canSpeak(language)) return;
  try {
    const speech = await synthesize(text, language);
    await playBase64Wav(speech.audioBase64);
  } catch {
    // TTS failure is non-fatal during onboarding
  }
}

// ─── Step types ───────────────────────────────────────────────────────────────

type Step = 'language' | 'name' | 'phone';

// ─── Component ────────────────────────────────────────────────────────────────

export default function RegisterScreen() {
  const [step, setStep] = useState<Step>('language');

  // Language step
  const [detectedRegion, setDetectedRegion] = useState<string | null>(null);
  const [locationLoading, setLocationLoading] = useState(true);
  const [selectedLang, setSelectedLang] = useState<DisplayLanguage>(getLanguage());
  const [nearbyLangs, setNearbyLangs] = useState<DisplayLanguage[]>([]);

  // Name + phone steps
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [nameError, setNameError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [saving, setSaving] = useState(false);

  // Animation
  const contentOpacity = useAnimatedValue(0);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  // Detect location on mount
  useEffect(() => {
    void (async () => {
      try {
        const result = await fetchLocation();
        if (!mounted.current) return;
        const region = result?.region ?? null;
        setDetectedRegion(region);
        const detected = languageFromRegion(region);
        const nearby = nearbyLanguagesForRegion(region);
        if (detected) {
          setSelectedLang(detected);
          setLanguage(detected);
        }
        setNearbyLangs(nearby.slice(0, 2));
      } catch {
        // silent; user picks manually
      } finally {
        if (mounted.current) {
          setLocationLoading(false);
          Animated.timing(contentOpacity, {
            toValue: 1,
            duration: 350,
            useNativeDriver: true,
          }).start();
        }
      }
    })();
  }, [contentOpacity]);

  // ── Language chips ordered: regional → en → hi → nearby → other ──────────
  const langChips: DisplayLanguage[] = (() => {
    const primary = languageFromRegion(detectedRegion);
    const chips: DisplayLanguage[] = [];
    if (primary) chips.push(primary);
    if (!chips.includes('en')) chips.push('en');
    if (!chips.includes('hi')) chips.push('hi');
    nearbyLangs.forEach((l) => {
      if (!chips.includes(l)) chips.push(l);
    });
    chips.push('other');
    return chips;
  })();

  // ── Advance from language step ────────────────────────────────────────────
  async function handleLanguageContinue() {
    const resolved = resolveLanguage(selectedLang);
    setLanguage(resolved);
    setStep('name');
    // Speak the name prompt once language is committed
    const prompt = t('onboard.step.name.prompt', undefined, resolved);
    void speakIfPossible(prompt, resolved);
  }

  // ── Advance from name step ────────────────────────────────────────────────
  function handleNameContinue() {
    if (!name.trim()) {
      const resolved = resolveLanguage(selectedLang);
      setNameError(t('register.nameRequired', undefined, resolved));
      return;
    }
    setNameError('');
    setStep('phone');
    const resolved = resolveLanguage(selectedLang);
    const prompt = t('onboard.step.phone.prompt', undefined, resolved);
    void speakIfPossible(prompt, resolved);
  }

  // ── Finish ────────────────────────────────────────────────────────────────
  async function handleFinish() {
    const resolved = resolveLanguage(selectedLang);
    if (!/^\d{10}$/.test(phone.replace(/\s/g, ''))) {
      setPhoneError(t('register.phoneInvalid', undefined, resolved));
      return;
    }
    setPhoneError('');
    setSaving(true);
    try {
      await saveProfile({
        name: name.trim(),
        phone: phone.replace(/\s/g, ''),
        language: selectedLang,
      });
      setLanguage(resolved);
      router.replace('/onboarding/greeting');
    } finally {
      setSaving(false);
    }
  }

  const resolved = resolveLanguage(selectedLang);

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.safe}>
      {/* Saffron header */}
      <View style={styles.header}>
        <Text style={styles.appName}>{t('app.name', undefined, resolved)}</Text>
        {/* Step dots */}
        <View style={styles.stepDots}>
          {(['language', 'name', 'phone'] as Step[]).map((s, i) => (
            <View
              key={s}
              style={[
                styles.dot,
                step === s && styles.dotActive,
                i < ['language', 'name', 'phone'].indexOf(step) && styles.dotDone,
              ]}
            />
          ))}
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* ── STEP: LANGUAGE ── */}
        {step === 'language' && (
          <Animated.View style={[styles.stepWrap, { opacity: contentOpacity }]}>
            <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
              {/* Agent bubble */}
              <View style={styles.agentBubble}>
                <Text style={styles.agentEmoji}>🙏</Text>
                <View style={styles.agentTextWrap}>
                  <Text style={styles.agentText}>
                    {t('onboard.step.language.title', undefined, resolved)}
                  </Text>
                  <Text style={styles.agentSubtext}>
                    {t('onboard.step.language.subtitle', undefined, resolved)}
                  </Text>
                </View>
              </View>

              {locationLoading && (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={colors.talk} />
                  <Text style={styles.loadingText}>
                    {t('register.locationFinding', undefined, 'en')}
                  </Text>
                </View>
              )}

              {/* Language chips */}
              <View style={styles.langGrid}>
                {langChips.map((lang) => {
                  const meta = LANG_META[lang];
                  const isSelected = selectedLang === lang;
                  const isPrimary = lang === languageFromRegion(detectedRegion);
                  return (
                    <Pressable
                      key={lang}
                      onPress={() => {
                        setSelectedLang(lang);
                        const r = resolveLanguage(lang);
                        setLanguage(r);
                      }}
                      style={({ pressed }) => [
                        styles.langChip,
                        isSelected && styles.langChipSelected,
                        isPrimary && styles.langChipPrimary,
                        pressed && styles.langChipPressed,
                      ]}>
                      {isPrimary && !isSelected && <Text style={styles.chipBadge}>📍</Text>}
                      <Text style={[styles.langNative, isSelected && styles.langTextSelected]}>
                        {meta.nativeLabel}
                      </Text>
                      <Text style={[styles.langLabel, isSelected && styles.langTextSelected]}>
                        {meta.label}
                      </Text>
                      {lang === 'other' && (
                        <Text style={[styles.otherNote, isSelected && styles.langTextSelected]}>
                          {t('onboard.other.note', undefined, 'en')}
                        </Text>
                      )}
                    </Pressable>
                  );
                })}
              </View>

              <Pressable
                onPress={handleLanguageContinue}
                disabled={locationLoading}
                style={({ pressed }) => [
                  styles.ctaBtn,
                  pressed && styles.ctaBtnPressed,
                  locationLoading && styles.ctaDisabled,
                ]}>
                <Text style={styles.ctaText}>
                  {t('onboard.step.language.continue', undefined, resolved)}
                </Text>
              </Pressable>
            </ScrollView>
          </Animated.View>
        )}

        {/* ── STEP: NAME ── */}
        {step === 'name' && (
          <View style={styles.stepWrap}>
            {/* Agent bubble */}
            <View style={styles.agentBubble}>
              <Text style={styles.agentEmoji}>🤱</Text>
              <View style={styles.agentTextWrap}>
                <Text style={styles.agentText}>
                  {t('onboard.step.name.prompt', undefined, resolved)}
                </Text>
                {!canSpeak(resolved) && (
                  <Text style={styles.noSpeechNote}>
                    {t('voice.cannotSpeak', undefined, resolved)}
                  </Text>
                )}
              </View>
            </View>

            <View style={styles.inputWrap}>
              <TextInput
                style={[styles.bigInput, nameError ? styles.inputError : null]}
                placeholder={t('onboard.step.name.hint', undefined, resolved)}
                placeholderTextColor={colors.textMuted}
                value={name}
                onChangeText={(v) => {
                  setName(v);
                  setNameError('');
                }}
                autoCapitalize="words"
                autoFocus
                returnKeyType="done"
                onSubmitEditing={handleNameContinue}
              />
              {nameError ? <Text style={styles.fieldError}>{nameError}</Text> : null}
            </View>

            <Pressable
              onPress={handleNameContinue}
              style={({ pressed }) => [styles.ctaBtn, pressed && styles.ctaBtnPressed]}>
              <Text style={styles.ctaText}>{t('onboard.next', undefined, resolved)}</Text>
            </Pressable>
          </View>
        )}

        {/* ── STEP: PHONE ── */}
        {step === 'phone' && (
          <View style={styles.stepWrap}>
            {/* Agent bubble */}
            <View style={styles.agentBubble}>
              <Text style={styles.agentEmoji}>📞</Text>
              <View style={styles.agentTextWrap}>
                <Text style={styles.agentText}>
                  {t('onboard.step.phone.prompt', undefined, resolved)}
                </Text>
                {!canSpeak(resolved) && (
                  <Text style={styles.noSpeechNote}>
                    {t('voice.cannotSpeak', undefined, resolved)}
                  </Text>
                )}
              </View>
            </View>

            <View style={styles.inputWrap}>
              <TextInput
                style={[styles.bigInput, phoneError ? styles.inputError : null]}
                placeholder={t('onboard.step.phone.hint', undefined, resolved)}
                placeholderTextColor={colors.textMuted}
                value={phone}
                onChangeText={(v) => {
                  setPhone(v);
                  setPhoneError('');
                }}
                keyboardType="phone-pad"
                maxLength={10}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={handleFinish}
              />
              {phoneError ? <Text style={styles.fieldError}>{phoneError}</Text> : null}
            </View>

            <Pressable
              onPress={handleFinish}
              disabled={saving}
              style={({ pressed }) => [
                styles.ctaBtn,
                styles.ctaBtnFinish,
                pressed && styles.ctaBtnPressed,
                saving && styles.ctaDisabled,
              ]}>
              {saving ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={styles.ctaText}>{t('onboard.finish', undefined, resolved)}</Text>
              )}
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  header: {
    backgroundColor: colors.talk,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  appName: {
    color: colors.onAccent,
    fontSize: fontSize.title,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  stepDots: { flexDirection: 'row', gap: spacing.sm },
  dot: {
    width: 10,
    height: 10,
    borderRadius: radius.full,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  dotActive: { backgroundColor: colors.onAccent, width: 24 },
  dotDone: { backgroundColor: 'rgba(255,255,255,0.8)' },

  stepWrap: {
    flex: 1,
    padding: spacing.lg,
    gap: spacing.lg,
  },
  scroll: { gap: spacing.lg, paddingBottom: spacing.xxl },

  // Agent bubble
  agentBubble: {
    flexDirection: 'row',
    backgroundColor: colors.agentLight,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.agent,
    alignItems: 'flex-start',
    marginTop: spacing.md,
  },
  agentEmoji: { fontSize: 40 },
  agentTextWrap: { flex: 1, gap: spacing.xs },
  agentText: {
    fontSize: fontSize.label,
    color: colors.agent,
    fontWeight: '700',
    lineHeight: 30,
  },
  agentSubtext: {
    fontSize: fontSize.body,
    color: colors.textMuted,
    lineHeight: 26,
  },
  noSpeechNote: {
    fontSize: fontSize.small,
    color: colors.textMuted,
    fontStyle: 'italic',
    marginTop: spacing.xs,
  },

  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  loadingText: { fontSize: fontSize.body, color: colors.textMuted },

  // Language grid
  langGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  langChip: {
    flexBasis: '45%',
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: MIN_TOUCH_TARGET + 16,
    justifyContent: 'center',
  },
  langChipPrimary: {
    borderColor: colors.talk,
    backgroundColor: colors.talkLight,
  },
  langChipSelected: {
    backgroundColor: colors.talk,
    borderColor: colors.talk,
  },
  langChipPressed: { opacity: 0.75 },
  chipBadge: { fontSize: 16, position: 'absolute', top: spacing.xs, right: spacing.sm },
  langNative: {
    fontSize: fontSize.label,
    fontWeight: '800',
    color: colors.text,
    textAlign: 'center',
  },
  langLabel: {
    fontSize: fontSize.small,
    color: colors.textMuted,
    textAlign: 'center',
  },
  langTextSelected: { color: colors.onAccent },
  otherNote: {
    fontSize: 11,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 16,
  },

  // Input
  inputWrap: { gap: spacing.sm },
  bigInput: {
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
    fontSize: fontSize.title,
    color: colors.text,
    backgroundColor: colors.surfaceAlt,
    minHeight: MIN_TOUCH_TARGET + 16,
  },
  inputError: { borderColor: colors.sos },
  fieldError: { fontSize: fontSize.small, color: colors.sos },

  // CTA
  ctaBtn: {
    backgroundColor: colors.talk,
    borderRadius: radius.lg,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
    elevation: 4,
    shadowColor: colors.talk,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  ctaBtnFinish: { backgroundColor: colors.success },
  ctaBtnPressed: { opacity: 0.85 },
  ctaDisabled: { opacity: 0.4 },
  ctaText: {
    fontSize: fontSize.label,
    fontWeight: '800',
    color: colors.onAccent,
    letterSpacing: 0.5,
  },
});
