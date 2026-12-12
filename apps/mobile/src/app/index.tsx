import { colors } from '@janani/shared';
import { Redirect } from 'expo-router';
import { ActivityIndicator, Text } from 'react-native';

import { prefs } from '@/lib/prefs';
import { useLang, useSession } from '@/lib/session';
import { BigButton, Centered, lineText, Prompt, s, Screen } from '@/ui/kit';

/**
 * Where to go on launch: Language picker (first open) → Welcome (1-tap Start) → phone login →
 * (server decides) ASHA Today, Home, or the single-turn voice sign-up.
 */
export default function Gate() {
  const { ready, lang, session, me, meError, refresh } = useSession();
  const l = useLang();

  if (!ready) return <Loading />;
  if (!lang || !session) return <Redirect href="/onboarding" />;
  if (meError && !me) {
    return (
      <Screen>
        <Centered>
          <Prompt text={lineText(meError === 'offline' || meError === 'timeout' ? 'common.offline' : 'common.tryAgain', l)} mood="supportive" />
          <Text style={s.heard}>{meError}</Text>
          <BigButton label={lineText('ui.retry', l)} onPress={() => void refresh()} />
        </Centered>
      </Screen>
    );
  }
  if (!me) return <Loading />;
  if (me.role === 'asha') return <Redirect href="/asha" />;
  if (!me.onboarding?.consented) return <Redirect href="/welcome/consent" />;
  if (me.mother?.onboarded) return <Redirect href="/home" />;
  return <Redirect href="/onboarding" />;
}

function Loading() {
  return <Screen><Centered><ActivityIndicator size="large" color={colors.saffron} /></Centered></Screen>;
}
