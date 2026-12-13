import { colors, space, type HomeBundle, type LangCode } from '@janani/shared';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Linking, Text, View } from 'react-native';

import { lineText, Prompt } from '@/ui/kit';
import { say, stopSpeaking } from '@/voice/player';
import { Card, p, Section, SmallButton } from './parts';

/** My ASHA: who she is, one tap to call or chat; her health centre; emergency numbers. */
export function AshaPane({ b, lang }: { b: HomeBundle; lang: LangCode }) {
  const a = b.asha;
  const call = (n: string) => void Linking.openURL(`tel:${n}`);
  const openChat = () => {
    stopSpeaking();
    router.push('/chat');
  };
  return (
    <>
      <Section id="home.section.asha" lang={lang} />
      {a ? (
        <Card>
          <View style={p.row}>
            {a.photoUrl ? <Image source={{ uri: a.photoUrl }} style={{ width: 64, height: 64, borderRadius: 32 }} />
              : <Text style={{ fontSize: 52 }}>👩‍⚕️</Text>}
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={p.title}>{a.name}</Text>
            </View>
          </View>
          <View style={{ gap: space.sm }}>
            <SmallButton kind="go" big icon="💬" label={`${lineText('home.btn.chat', lang)}`} onPress={openChat} />
            <SmallButton kind="go" big icon="📞" label={`${lineText('asha.call', lang)} ${a.name}`} onPress={() => call(a.phone)} />
          </View>
        </Card>
      ) : (
        <Prompt text={lineText('asha.none', lang)} mood="supportive" onReplay={() => void say('asha.none', lang)} />
      )}
      {b.facility ? (
        <Card>
          <Text style={p.meta}>{lineText('asha.facility', lang)}</Text>
          <Text style={[p.body, { fontWeight: '700' }]}>🏥 {b.facility.name}</Text>
          {b.facility.pmsma ? <Text style={p.body}>{lineText('home.pmsma', lang)}</Text> : null}
          {b.facility.phone ? <SmallButton icon="📞" label={b.facility.phone} onPress={() => call(b.facility!.phone!)} /> : null}
        </Card>
      ) : null}
      <Card tone="alert">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <SmallButton big danger icon="🚑" label={lineText('sos.callNumber', lang, { number: b.numbers.ambulance })} onPress={() => call(b.numbers.ambulance)} />
          <SmallButton big icon="🚐" label={lineText('sos.callNumber', lang, { number: b.numbers.maternalTransport })} onPress={() => call(b.numbers.maternalTransport)} />
          <SmallButton big icon="☎️" label={lineText('sos.callNumber', lang, { number: b.numbers.healthHelpline })} onPress={() => call(b.numbers.healthHelpline)} />
          <SmallButton big danger icon="🆘" label={lineText('sos.callNumber', lang, { number: b.numbers.emergency })} onPress={() => call(b.numbers.emergency)} />
        </View>
        <Text style={[p.meta, { color: colors.redText }]}>{lineText('home.jssk', lang)}</Text>
      </Card>
      <View style={{ height: 24 }} />
    </>
  );
}
