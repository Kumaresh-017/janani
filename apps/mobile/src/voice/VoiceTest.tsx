import { colors, LINES, REVIEWED_LANGS, resolveLine, space, typography, type LangCode } from '@janani/shared';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '@/lib/api';
import { CLIPS } from './audioManifest.generated';
import { say, speakText, stopSpeaking, type Said } from './player';
import { useVoiceRecorder } from './recorder';
import { useSpokenTiles } from './useSpokenTiles';

const MONTHS = ['onb.month.1', 'onb.month.2', 'onb.month.3'];

/** Debug-screen panel: proves each step of the voice chain on this phone. */
export function VoiceTest() {
  const [lang, setLang] = useState<LangCode>('ta');
  const [last, setLast] = useState<string>('');
  const show = (r: Said | null) => setLast(r ? `${r.source} · ${r.lang}${r.machine ? ' · machine' : ''} · ${r.text}` : 'no line');
  const tiles = useSpokenTiles(MONTHS, lang, { intro: 'onb.months.ask', autoplay: false });
  const mic = useVoiceRecorder(async (rec) => {
    if (!rec) return setLast('mic: heard nothing');
    setLast(`mic: ${rec.reason}, ${Math.round(rec.durationMs / 100) / 10} s; transcribing…`);
    try {
      const r = await api.stt(rec.uri, lang);
      setLast(`heard (${r.lang ?? '?'}, ${r.ms} ms): ${r.text}${r.safety ? ' · SAFETY MATCH' : ''}`);
    } catch (e) {
      setLast(`mic ok (${rec.uri.split('/').pop()}); STT: ${e instanceof ApiError ? e.code : String(e)}`);
    }
  });
  const bundled = Object.keys(CLIPS[lang] ?? {}).length;

  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.row}>
        {REVIEWED_LANGS.map((l) => (
          <Btn key={l} label={l} on={l === lang} onPress={() => setLang(l)} />
        ))}
      </View>
      <Text style={styles.text}>Bundled clips for {lang}: {bundled} of {Object.keys(LINES).length} lines</Text>
      <View style={styles.row}>
        <Btn label="SOS line (bundled)" onPress={() => void say('sos.start', lang).then(show)} />
        <Btn label="Name (live)" onPress={() => void say('onb.name.readback', lang, { name: 'Meena' }).then(show)} />
        <Btn label="Phone voice" onPress={() => void speakText(resolveLine('common.thanks', lang)!.text, lang, { only: 'device' }).then(show)} />
        <Btn label="Months + tiles" onPress={tiles.playAll} />
        <Btn label={mic.phase === 'listening' ? `Stop (${(mic.level ?? -160).toFixed(0)} dB)` : 'Mic'} on={mic.phase === 'listening'} onPress={() => void mic.start()} />
        <Btn label="Stop" onPress={stopSpeaking} />
      </View>
      <View style={styles.row}>
        {MONTHS.map((id, i) => (
          <Btn key={id} label={resolveLine(id, lang)?.text ?? id} on={tiles.active === i} onPress={() => tiles.speakOne(i)} />
        ))}
      </View>
      {mic.phase === 'denied' && <Text style={[styles.text, { color: colors.redText }]}>Microphone permission denied</Text>}
      <Text style={styles.text}>{last}</Text>
    </View>
  );
}

function Btn({ label, onPress, on }: { label: string; onPress: () => void; on?: boolean }) {
  return (
    <Pressable onPress={onPress} style={[styles.btn, on && { backgroundColor: colors.navy }]}>
      <Text style={[styles.btnText, on && { color: colors.white }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  btn: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 12, backgroundColor: colors.ashaBg },
  btnText: { ...typography.body, color: colors.navy },
  text: { ...typography.body, color: colors.text },
});
