import { colors, gestation, space, todayIso, weekLineId } from '@janani/shared';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '@/lib/api';
import { prefs } from '@/lib/prefs';
import { useLang } from '@/lib/session';
import { BigButton, lineText, Tile, Tiles } from '@/ui/kit';
import { say, sayLines, stopSpeaking } from '@/voice/player';

type Step = 'mood' | 'phone' | 'bye';

/** Weekly check-in, phone-call style (docs/user-flows.md §5): mood, baby fact, phone time, safety, bye. */
export default function Checkin() {
  const lang = useLang();
  const b = useMemo(() => prefs.cachedHome(), []);
  const [step, setStep] = useState<Step>('mood');
  const [mood, setMood] = useState<'good' | 'okay' | 'low' | null>(null);
  const name = b?.mother.name ?? '';
  useEffect(() => { void sayLines([{ id: 'checkin.hello', params: { name } }, { id: 'checkin.feeling.ask' }], lang); return () => stopSpeaking(); }, []);

  const pickMood = async (m: 'good' | 'okay' | 'low') => {
    setMood(m);
    const g = b?.mother.edd ? gestation(b.mother.edd, todayIso()) : null;
    setStep('phone');
    await sayLines([{ id: m === 'low' ? 'checkin.feeling.low' : 'checkin.feeling.good' }, ...(g ? [{ id: 'checkin.babyIntro' }, { id: weekLineId(g.weeks) }] : []), { id: 'checkin.phoneTime.ask' }], lang);
  };
  const pickTime = async (t: string) => {
    setStep('bye');
    void api.checkin({ mood: mood ?? 'okay', phoneTime: t }).catch(() => {});
    await sayLines([{ id: 'checkin.safety' }, { id: 'checkin.bye' }], lang);
    router.back();
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.navy, padding: space.lg, gap: space.lg }}>
      <Text style={{ color: colors.white, fontSize: 64, textAlign: 'center', marginTop: space.xxxl }}>📞</Text>
      {step === 'mood' ? (
        <Tiles columns={3}>
          <Tile icon="😊" label={lineText('mood.good', lang)} tone="yes" onPress={() => void pickMood('good')} />
          <Tile icon="😐" label={lineText('mood.okay', lang)} onPress={() => void pickMood('okay')} />
          <Tile icon="😔" label={lineText('mood.low', lang)} tone="no" onPress={() => void pickMood('low')} />
        </Tiles>
      ) : null}
      {step === 'phone' ? (
        <Tiles>
          {(['morning', 'afternoon', 'evening', 'night'] as const).map((t) => (
            <Tile key={t} icon={{ morning: '🌅', afternoon: '☀️', evening: '🌇', night: '🌙' }[t]} label={lineText(`time.${t}`, lang)} onPress={() => void pickTime(t)} />
          ))}
        </Tiles>
      ) : null}
      <View style={{ marginTop: 'auto' }}>
        <BigButton kind="secondary" label={lineText('ui.close', lang)} onPress={() => { stopSpeaking(); router.back(); }} />
      </View>
    </SafeAreaView>
  );
}
