import { colors, radius, scriptFontStyle, space, typography } from '@janani/shared';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { CONSENT_VERSION } from '@/lib/consent';
import { prefs } from '@/lib/prefs';
import { useLang, useSession } from '@/lib/session';
import { BigButton, Prompt, Screen } from '@/ui/kit';
import { lineText } from '@/ui/kit';
import { say, stopSpeaking } from '@/voice/player';

/**
 * Screen 1 of the self sign-up (docs §1): one warm line, then automatically advances
 * once Janani finishes speaking (so no screen tap is required), while keeping the Start
 * button and Change language pill available if she taps early.
 */
export default function WelcomeScreen() {
  const lang = useLang();
  const { session, refresh } = useSession();
  const [busy, setBusy] = useState(false);
  const cancelled = useRef(false);

  async function start() {
    if (busy || cancelled.current) return;
    setBusy(true);
    stopSpeaking();
    prefs.setConsent({ version: CONSENT_VERSION, at: new Date().toISOString(), under18: false });
    // Already logged in (she came back): send consent now and let the gate route her.
    if (session) { await refresh(); router.replace('/'); return; }
    router.replace('/welcome/phone');
  }

  useEffect(() => {
    cancelled.current = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    void say('onb.welcome', lang).then(() => {
      if (cancelled.current) return;
      timer = setTimeout(() => { void start(); }, 500);
    });
    return () => {
      cancelled.current = true;
      if (timer) clearTimeout(timer);
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  return (
    <Screen footer={<BigButton label={lineText('ui.start', lang)} icon="▶" onPress={() => void start()} busy={busy} />}>
      <Pressable
        onPress={() => { cancelled.current = true; stopSpeaking(); router.push('/welcome/lang'); }}
        accessibilityRole="button"
        accessibilityLabel={lineText('ui.changeLanguage', lang)}
        style={w.pill}
      >
        <Text style={[w.pillText, scriptFontStyle(lang)]}>🌐 {lineText('ui.changeLanguage', lang)}</Text>
      </Pressable>
      <Prompt text={lineText('onb.welcome', lang)} mood="welcoming" onReplay={() => void say('onb.welcome', lang)} />
    </Screen>
  );
}

const w = StyleSheet.create({
  pill: {
    alignSelf: 'flex-end',
    backgroundColor: colors.white,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.sandDeep,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
  pillText: { ...typography.meta, lineHeight: 21, color: colors.navy, fontWeight: '700' },
});
