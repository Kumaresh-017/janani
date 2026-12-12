import { colors, isSosCategory, space } from '@janani/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { api } from '@/lib/api';
import { logger } from '@/lib/log';
import { useLang } from '@/lib/session';
import { BigButton, lineText, MicButton, Prompt, Screen } from '@/ui/kit';
import { say, stopSpeaking } from '@/voice/player';
import { useVoiceRecorder } from '@/voice/recorder';

/**
 * Ask Janani (docs/user-flows.md §5). Danger words are caught by fixed rules first (here and on
 * the server); Claude only picks a reviewed answer. Symptoms and medicines go to her ASHA.
 */
export default function Ask() {
  const lang = useLang();
  const [said, setSaid] = useState<string>('ask.prompt');
  const [heard, setHeard] = useState('');
  const [danger, setDanger] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  useEffect(() => { void say('ask.prompt', lang); return () => stopSpeaking(); }, [lang]);
  const speak = (id: string) => { setSaid(id); void say(id, lang); };

  const mic = useVoiceRecorder(async (rec) => {
    if (!rec) { speak('common.notHeard'); return; }
    setThinking(true);
    void say('ask.checking', lang);
    try {
      const { text } = await api.stt(rec.uri, lang);
      setHeard(text);
      const r = await api.ask(text, lang);
      logger.info('app', 'ask', { category: r.category, faq: r.faq });
      if (r.danger) { setDanger(r.danger); speak('danger.overlay'); }
      else if (r.safety === 'selfHarm') speak('checkin.selfHarm');
      else if (r.faq) speak(`${r.faq}.a`);
      else if (r.category === 'tell_asha') speak('chat.tellAsha');
      else if (r.escalate) speak(r.category === 'medicine' ? 'common.medical' : 'ask.symptom');
      else speak('ask.dontKnow');
    } catch {
      speak('ask.offline');
    } finally { setThinking(false); }
  });

  const goBack = () => { stopSpeaking(); if (router.canGoBack()) router.back(); else router.replace('/home'); };

  return (
    <Screen onBack={goBack} backLabel={lineText('ui.close', lang)}>
      <Prompt text={lineText(said, lang)} mood={danger ? 'supportive' : 'speaking'} onReplay={() => void say(said, lang)} />
      {heard ? <Text style={{ fontSize: 15, color: colors.textMuted, textAlign: 'center' }}>“{heard}”</Text> : null}
      {danger ? (
        <Pressable onPress={() => router.replace({ pathname: '/sos', params: isSosCategory(danger) ? { cat: danger } : {} })}
          style={{ backgroundColor: colors.red, borderRadius: 28, paddingVertical: 22, alignItems: 'center' }} accessibilityRole="button">
          <Text style={{ color: colors.white, fontSize: 26, fontWeight: '900' }}>🆘 {lineText('ui.sos', lang)}</Text>
        </Pressable>
      ) : null}
      <View style={{ alignItems: 'center', marginVertical: space.lg }}>
        <MicButton phase={thinking ? 'thinking' : mic.phase} level={mic.level} label={lineText('ui.listening', lang)} onPress={() => { stopSpeaking(); void mic.start(); }} />
      </View>
      <BigButton kind="secondary" icon="❓" label={lineText('home.btn.faq', lang)} onPress={() => router.push('/faq')} />
    </Screen>
  );
}
