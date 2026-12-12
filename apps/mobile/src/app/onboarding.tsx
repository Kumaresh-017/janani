import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';

import { api, ApiError, type OnbAnswer } from '@/lib/api';
import { logger } from '@/lib/log';
import { prefs } from '@/lib/prefs';
import { useLang, useSession } from '@/lib/session';
import { JsonOnboarding } from '@/onboarding/JsonOnboarding';
import { DoorA, sayDone, type StepProps } from '@/onboarding/steps';
import { BigButton, Centered, lineText, Prompt, s, Screen } from '@/ui/kit';
import { say } from '@/voice/player';

/**
 * Onboarding entrypoint:
 * - Invited mothers (Door A) confirm "Are you {name}?" first.
 * - Everyone else runs the JSON-driven onboarding flow (content/onboarding-flow.json).
 */
export default function Onboarding() {
  const lang = useLang();
  const { lang: storedLang, session, me, setMe } = useSession();
  const [error, setError] = useState<string | null>(null);
  const lastAnswer = useRef<OnbAnswer | null>(null);
  const finishing = useRef(false);

  const next = me?.onboarding?.next;
  useEffect(() => {
    if (next !== 'done' || !me || finishing.current || me.onboarding?.door !== 'A') return;
    finishing.current = true;
    void sayDone(me, lang).then(() => router.replace('/home'));
  }, [next, me, lang]);

  async function submit(a: OnbAnswer) {
    lastAnswer.current = a;
    setError(null);
    try {
      setMe(await api.onboarding({ answer: a }));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'failed';
      logger.warn('app', 'answer not saved', { step: a.step, code });
      setError(code);
      void say(code === 'offline' || code === 'timeout' ? 'common.offline' : 'common.tryAgain', lang);
    }
  }

  if (error) {
    return (
      <Screen>
        <Centered>
          <Prompt text={lineText(error === 'offline' || error === 'timeout' ? 'common.offline' : 'common.tryAgain', lang)} mood="supportive" />
          <Text style={s.heard}>{error}</Text>
          <BigButton label={lineText('ui.retry', lang)} onPress={() => lastAnswer.current && void submit(lastAnswer.current)} />
        </Centered>
      </Screen>
    );
  }

  if (session && me?.onboarding?.next === 'doorA') {
    const p: StepProps = { lang, me, submit, setMe, progress: { done: 0, total: 1 } };
    return <DoorA key="doorA" {...p} />;
  }

  const initialStep = !storedLang ? 'language'
    : !session && !prefs.consent() ? 'intro_consent'
    : !session && !prefs.pendingName() ? 'name'
    : !session ? 'phone'
    : 'months';

  return <JsonOnboarding initialStep={initialStep} />;
}
