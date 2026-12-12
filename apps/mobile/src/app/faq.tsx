import { LINES } from '@janani/shared';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text } from 'react-native';

import { useLang } from '@/lib/session';
import { BigButton, lineText, Prompt, Screen, Tile, Tiles } from '@/ui/kit';
import { say, stopSpeaking } from '@/voice/player';

const CATS: Record<string, string> = { food: '🍲', body: '🤰', checkups: '🏥', baby: '👶', rest: '😴', money: '💰' };

/** Common questions, by picture category. Works with no internet: bundled clips or the phone's voice. */
export default function Faq() {
  const lang = useLang();
  const [cat, setCat] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { void say('faq.intro', lang); return () => stopSpeaking(); }, [lang]);
  const qs = useMemo(() => Object.keys(LINES).filter((k) => cat && k.startsWith(`faq.${cat}.`) && k.endsWith('.q')).map((k) => k.slice(0, -2)), [cat]);
  const goBack = () => { stopSpeaking(); if (router.canGoBack()) router.back(); else router.replace('/ask'); };
  const closeCategory = () => { stopSpeaking(); setCat(null); setOpen(null); };
  if (!cat) {
    return (
      <Screen onBack={goBack} backLabel={lineText('ui.close', lang)}>
        <Prompt text={lineText('faq.intro', lang)} onReplay={() => void say('faq.intro', lang)} />
        <Tiles>{Object.entries(CATS).map(([c, icon]) => <Tile key={c} icon={icon} label={lineText(`faq.cat.${c}`, lang)} onPress={() => setCat(c)} />)}</Tiles>
      </Screen>
    );
  }
  return (
    <Screen onBack={closeCategory} backLabel={lineText('ui.close', lang)} footer={<BigButton kind="quiet" label={lineText('ui.close', lang)} onPress={closeCategory} />}>
      {qs.map((q) => (
        <Tile key={q} icon={CATS[cat]} label={lineText(`${q}.q`, lang)} lines={3} active={open === q}
          sub={open === q ? undefined : '🔊'} onPress={() => { setOpen(q); void say(`${q}.q`, lang).then(() => say(`${q}.a`, lang)); }} />
      ))}
      {open ? <Text style={{ fontSize: 18, lineHeight: 26 }}>{lineText(`${open}.a`, lang)}</Text> : null}
    </Screen>
  );
}
