import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getLanguage, LANGUAGES, setLanguage, t, type Language } from '@/i18n';
import { languageFromRegion } from '@/lib/locationLanguage';
import { saveProfile } from '@/lib/profile';
import { colors, fontSize, MIN_TOUCH_TARGET, spacing } from '@/theme';

const LANGUAGE_LABELS: Record<Language, string> = {
  as: 'অসমীয়া',
  hi: 'हिन्दी',
  en: 'English',
};

type LocationStatus = 'finding' | 'done' | 'denied';

export default function RegisterScreen() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [language, setLang] = useState<Language>(getLanguage());
  const [locationStatus, setLocationStatus] = useState<LocationStatus>('finding');
  const [nameError, setNameError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          setLocationStatus('denied');
          return;
        }
        const coords = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Low,
        });
        const [place] = await Location.reverseGeocodeAsync(coords.coords);
        const detected = languageFromRegion(place?.region);
        if (detected) {
          setLang(detected);
          setLanguage(detected);
        }
        setLocationStatus('done');
      } catch {
        setLocationStatus('denied');
      }
    })();
  }, []);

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
      router.replace('/');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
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
          {locationStatus === 'finding' && (
            <>
              <ActivityIndicator size="small" color={colors.talk} />
              <Text style={styles.locationText}>
                {t('register.locationFinding', undefined, language)}
              </Text>
            </>
          )}
          {locationStatus === 'done' && (
            <Text style={styles.locationDone}>
              ✓ {t('register.locationDone', undefined, language)}
            </Text>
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
              onPress={() => setLang(lang)}
              style={({ pressed }) => [
                styles.langChip,
                lang === language && styles.langChipSelected,
                pressed && styles.langChipPressed,
              ]}>
              <Text style={[styles.langChipText, lang === language && styles.langChipTextSelected]}>
                {LANGUAGE_LABELS[lang]}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Submit */}
        <Pressable
          onPress={handleSubmit}
          disabled={saving}
          style={({ pressed }) => [styles.submitBtn, pressed && styles.submitBtnPressed]}>
          {saving ? (
            <ActivityIndicator color={colors.onAccent} />
          ) : (
            <Text style={styles.submitText}>{t('register.submit', undefined, language)}</Text>
          )}
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.lg, gap: spacing.sm },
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
    lineHeight: 26,
  },
  label: { fontSize: fontSize.body, fontWeight: '600', color: colors.text, marginTop: spacing.md },
  input: {
    borderWidth: 2,
    borderColor: colors.surface,
    borderRadius: 12,
    padding: spacing.md,
    fontSize: fontSize.body,
    color: colors.text,
    backgroundColor: colors.surface,
    minHeight: MIN_TOUCH_TARGET,
  },
  inputError: { borderColor: colors.sos },
  error: { fontSize: 14, color: colors.sos },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 4 },
  locationText: { fontSize: 14, color: colors.textMuted },
  locationDone: { fontSize: 14, color: '#2E7D32' },
  locationDenied: { fontSize: 14, color: colors.sos },
  langRow: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', marginTop: spacing.sm },
  langChip: {
    borderRadius: 24,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  langChipSelected: { backgroundColor: colors.talk },
  langChipPressed: { opacity: 0.75 },
  langChipText: { fontSize: fontSize.body, color: colors.text, fontWeight: '600' },
  langChipTextSelected: { color: colors.onAccent },
  submitBtn: {
    marginTop: spacing.xl,
    backgroundColor: colors.talk,
    borderRadius: 16,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
  },
  submitBtnPressed: { backgroundColor: colors.talkPressed },
  submitText: { fontSize: fontSize.label, fontWeight: '700', color: colors.onAccent },
});
