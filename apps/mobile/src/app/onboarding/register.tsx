import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useAnimatedValue,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getLanguage, LANGUAGES, setLanguage, t, type Language } from '@/i18n';
import { languageFromRegion } from '@/lib/locationLanguage';
import { saveProfile } from '@/lib/profile';
import { colors, fontSize, MIN_TOUCH_TARGET, radius, spacing } from '@/theme';

const LANGUAGE_LABELS: Record<Language, string> = {
  ta: 'தமிழ்',
  as: 'অসমীয়া',
  hi: 'हिन्दी',
  en: 'English',
};

type LocationStatus = 'finding' | 'done' | 'denied';

/** Fetches location with a 10-second timeout; returns null if unavailable. */
async function fetchLocation(): Promise<{ region: string | null } | null> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') return null;
  // Race the location lookup against a 10-second timeout.
  const locationPromise = Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.Low,
  });
  const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000));
  const coords = await Promise.race([locationPromise, timeoutPromise]);
  if (!coords) return null;
  const places = await Location.reverseGeocodeAsync(coords.coords).catch(() => []);
  const place = places[0];
  return { region: place?.region ?? null };
}

export default function RegisterScreen() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [language, setLang] = useState<Language>(getLanguage());
  const [locationStatus, setLocationStatus] = useState<LocationStatus>('finding');
  const [nameError, setNameError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [saving, setSaving] = useState(false);

  // Fade-in animation for the form after language is known
  const formOpacity = useAnimatedValue(0);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  useEffect(() => {
    void (async () => {
      try {
        const result = await fetchLocation();
        if (!mounted.current) return;
        if (result) {
          const detected = languageFromRegion(result.region);
          if (detected) {
            setLang(detected);
            setLanguage(detected);
          }
          setLocationStatus('done');
        } else {
          setLocationStatus('denied');
        }
      } catch {
        if (mounted.current) setLocationStatus('denied');
      } finally {
        // Fade in the form once we know the language (found or fallback)
        Animated.timing(formOpacity, { toValue: 1, duration: 400, useNativeDriver: true }).start();
      }
    })();
  }, [formOpacity]);

  function validate(): boolean {
    let ok = true;
    if (!name.trim()) {
      setNameError(t('register.nameRequired', undefined, language));
      ok = false;
    } else {
      setNameError('');
    }
    if (!/^\d{10}$/.test(phone.replace(/\s/g, ''))) {
      setPhoneError(t('register.phoneInvalid', undefined, language));
      ok = false;
    } else {
      setPhoneError('');
    }
    return ok;
  }

  async function handleSubmit() {
    if (!validate()) return;
    setSaving(true);
    try {
      await saveProfile({ name: name.trim(), phone: phone.replace(/\s/g, ''), language });
      setLanguage(language);
      router.replace('/onboarding/greeting');
    } finally {
      setSaving(false);
    }
  }

  const isLoading = locationStatus === 'finding';

  return (
    <SafeAreaView style={styles.safe}>
      {/* Decorative top band */}
      <View style={styles.topBand}>
        <Text style={styles.appName}>{t('app.name', undefined, language)}</Text>
        <Text style={styles.tagline}>{t('app.tagline', undefined, language)}</Text>
      </View>

      {/* Loading state while detecting location */}
      {isLoading && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color={colors.talk} />
          <Text style={styles.loadingText}>
            {t('register.locationFinding', undefined, language)}
          </Text>
        </View>
      )}

      <Animated.View style={[styles.formWrap, { opacity: formOpacity }]}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>{t('register.title', undefined, language)}</Text>
          <Text style={styles.subtitle}>{t('register.subtitle', undefined, language)}</Text>

          {/* Name */}
          <Text style={styles.label}>{t('register.name', undefined, language)}</Text>
          <TextInput
            style={[styles.input, nameError ? styles.inputError : null]}
            placeholder={t('register.namePlaceholder', undefined, language)}
            placeholderTextColor={colors.textMuted}
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            returnKeyType="next"
          />
          {nameError ? <Text style={styles.error}>{nameError}</Text> : null}

          {/* Phone */}
          <Text style={styles.label}>{t('register.phone', undefined, language)}</Text>
          <TextInput
            style={[styles.input, phoneError ? styles.inputError : null]}
            placeholder={t('register.phonePlaceholder', undefined, language)}
            placeholderTextColor={colors.textMuted}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            maxLength={10}
            returnKeyType="done"
          />
          {phoneError ? <Text style={styles.error}>{phoneError}</Text> : null}

          {/* Language */}
          <Text style={styles.label}>{t('register.language', undefined, language)}</Text>
          <View style={styles.locationRow}>
            {locationStatus === 'done' && (
              <View style={styles.locationBadge}>
                <Text style={styles.locationBadgeText}>
                  ✓ {t('register.locationDone', undefined, language)}
                </Text>
              </View>
            )}
            {locationStatus === 'denied' && (
              <Text style={styles.locationDenied}>
                {t('register.locationDenied', undefined, language)}
              </Text>
            )}
          </View>
          <View style={styles.langRow}>
            {LANGUAGES.map((lang) => (
              <Pressable
                key={lang}
                onPress={() => {
                  setLang(lang);
                  setLanguage(lang);
                }}
                style={({ pressed }) => [
                  styles.langChip,
                  lang === language && styles.langChipSelected,
                  pressed && styles.langChipPressed,
                ]}>
                <Text
                  style={[styles.langChipText, lang === language && styles.langChipTextSelected]}>
                  {LANGUAGE_LABELS[lang]}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* Submit */}
          <Pressable
            onPress={handleSubmit}
            disabled={saving || isLoading}
            style={({ pressed }) => [
              styles.submitBtn,
              pressed && styles.submitBtnPressed,
              (saving || isLoading) && styles.submitBtnDisabled,
            ]}>
            {saving ? (
              <ActivityIndicator color={colors.onAccent} />
            ) : (
              <Text style={styles.submitText}>{t('register.submit', undefined, language)}</Text>
            )}
          </Pressable>
        </ScrollView>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  topBand: {
    backgroundColor: colors.talk,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
  },
  appName: {
    color: colors.onAccent,
    fontSize: fontSize.headline,
    fontWeight: '800',
    letterSpacing: 1,
  },
  tagline: {
    color: colors.onAccent,
    fontSize: fontSize.body,
    opacity: 0.9,
    marginTop: spacing.xs,
  },
  loadingOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  loadingText: {
    fontSize: fontSize.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
  formWrap: { flex: 1 },
  scroll: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.xxl },
  title: {
    fontSize: fontSize.title,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  subtitle: {
    fontSize: fontSize.body,
    color: colors.textMuted,
    marginBottom: spacing.lg,
    lineHeight: 28,
  },
  label: {
    fontSize: fontSize.body,
    fontWeight: '600',
    color: colors.text,
    marginTop: spacing.md,
  },
  input: {
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    fontSize: fontSize.body,
    color: colors.text,
    backgroundColor: colors.surfaceAlt,
    minHeight: MIN_TOUCH_TARGET,
  },
  inputError: { borderColor: colors.sos },
  error: { fontSize: fontSize.small, color: colors.sos },
  locationRow: { marginTop: spacing.xs },
  locationBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.successLight,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  locationBadgeText: { fontSize: fontSize.small, color: colors.success, fontWeight: '600' },
  locationDenied: { fontSize: fontSize.small, color: colors.sos },
  langRow: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', marginTop: spacing.sm },
  langChip: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.border,
  },
  langChipSelected: { backgroundColor: colors.talk, borderColor: colors.talk },
  langChipPressed: { opacity: 0.75 },
  langChipText: { fontSize: fontSize.body, color: colors.text, fontWeight: '600' },
  langChipTextSelected: { color: colors.onAccent },
  submitBtn: {
    marginTop: spacing.xl,
    backgroundColor: colors.talk,
    borderRadius: radius.lg,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
    elevation: 3,
  },
  submitBtnPressed: { backgroundColor: colors.talkPressed },
  submitBtnDisabled: { opacity: 0.5 },
  submitText: { fontSize: fontSize.label, fontWeight: '700', color: colors.onAccent },
});
