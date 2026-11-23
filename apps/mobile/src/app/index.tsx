import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SOSButton } from '@/components/SOSButton';
import { TalkButton } from '@/components/TalkButton';
import { t } from '@/i18n';
import { colors, fontSize, spacing } from '@/theme';

// Placeholder home screen: the buttons do nothing until the voice (Phase 1) and SOS (Phase 7) work lands.
function notImplemented() {}

export default function HomeScreen() {
  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.title}>{t('app.name')}</Text>
      <View style={styles.talk}>
        <TalkButton onPress={notImplemented} />
      </View>
      <SOSButton onPress={notImplemented} />
      {__DEV__ && (
        <Link href="/debug/voice" style={styles.devLink}>
          {t('debug.voice.link')}
        </Link>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xl,
    backgroundColor: colors.background,
  },
  title: {
    color: colors.text,
    fontSize: fontSize.title,
    fontWeight: '700',
  },
  talk: {
    flex: 1,
    justifyContent: 'center',
  },
  devLink: {
    marginTop: spacing.md,
    padding: spacing.md,
    color: colors.textMuted,
    fontSize: fontSize.body,
    textDecorationLine: 'underline',
  },
});
