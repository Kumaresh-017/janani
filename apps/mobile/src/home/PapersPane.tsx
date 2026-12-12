import { colors, space, type HomeBundle, type LangCode, type PaperKind } from '@janani/shared';
import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, type ApiError } from '@/lib/api';
import { takePhoto } from '@/lib/photo';
import { lineText, Prompt, Tile, Tiles } from '@/ui/kit';
import { say } from '@/voice/player';
import { explainError } from './HomePane';
import { Card, p, Section, SmallButton, spokenDate } from './parts';

const ICON: Record<PaperKind, string> = { card: '📗', report: '🧪', insurance: '💳' };

/** My papers: photos of her card, reports and health card, kept safe and visible to her ASHA. */
export function PapersPane({ b, lang, offline, accept }: { b: HomeBundle; lang: LangCode; offline: boolean; accept: (b: HomeBundle) => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  async function add(kind: PaperKind) {
    setAsking(false);
    if (offline) { void say('papers.needInternet', lang); return; }
    const photo = await takePhoto();
    if (!photo) return;
    setBusy(true);
    try {
      accept(await api.uploadPaper(kind, photo.uri));
      void say('papers.saved', lang);
    } catch (e) {
      if ((e as ApiError).code === 'no_checkup') void say('common.ashaWillHelp', lang);
      else explainError(e, lang, 'papers.needInternet');
    } finally { setBusy(false); }
  }

  async function open(ref: string) {
    setViewing(ref);
    setUrl(null);
    try { setUrl((await api.paperUrl(ref)).url); } catch (e) { setViewing(null); explainError(e, lang, 'papers.needInternet'); }
  }

  return (
    <>
      <Section id="home.section.papers" lang={lang}
        right={<SmallButton kind="go" icon="📷" label={lineText('ui.takePhoto', lang)} onPress={() => { setAsking(true); void say('papers.whichKind', lang); }} />} />
      {busy ? <Card><ActivityIndicator color={colors.saffron} /><Text style={p.meta}>{lineText('ui.oneMoment', lang)}</Text></Card> : null}
      {asking ? (
        <Card tone="warm">
          <Prompt small text={lineText('papers.whichKind', lang)} onReplay={() => void say('papers.whichKind', lang)} />
          <Tiles columns={2}>
            {(['report', 'card', 'insurance'] as const).map((k) => <Tile key={k} icon={ICON[k]} label={lineText(`papers.${k}`, lang)} lines={3} onPress={() => void add(k)} />)}
          </Tiles>
          <SmallButton label={lineText('ui.close', lang)} onPress={() => { setAsking(false); void say('common.ok', lang); }} />
        </Card>
      ) : null}
      {b.papers.length === 0 && !asking ? (
        <Prompt text={lineText('papers.empty', lang)} mood="supportive" onReplay={() => void say('papers.empty', lang)} />
      ) : null}
      {b.papers.map((x) => (
        <Card key={x.ref} onPress={() => void open(x.ref)}>
          <View style={p.row}>
            <Text style={{ fontSize: 34 }}>{ICON[x.kind]}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[p.body, { fontWeight: '600' }]}>{lineText(`papers.${x.kind}`, lang)}{x.kind === 'report' && x.label ? ` · ${lineText(`checkup.${x.label}`, lang)}` : ''}</Text>
              <Text style={p.meta}>{spokenDate(x.at.slice(0, 10), lang)}</Text>
            </View>
            <Text style={{ fontSize: 22 }}>›</Text>
          </View>
        </Card>
      ))}
      <View style={{ height: 24 }} />
      <Modal visible={!!viewing} animationType="fade" onRequestClose={() => setViewing(null)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
          <Pressable onPress={() => setViewing(null)} style={{ padding: space.lg, alignSelf: 'flex-start' }} accessibilityRole="button" accessibilityLabel={lineText('ui.close', lang)}>
            <Text style={{ color: '#fff', fontSize: 32 }}>✕</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            {url ? <Image source={{ uri: url }} style={{ flex: 1 }} contentFit="contain" /> : <ActivityIndicator style={{ flex: 1 }} color="#fff" />}
          </View>
        </SafeAreaView>
      </Modal>
    </>
  );
}
