import {
  aidLineIds,
  colors,
  dangerCategory,
  isSosCategory,
  numbersFor,
  radius,
  scriptFontStyle,
  SOS_CATEGORIES,
  SOS_COUNTDOWN_SECONDS,
  SOS_ICON,
  space,
  type SosCategory,
  type StateCode,
  type StateNumbers,
} from '@janani/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '@/lib/api';
import { env } from '@/lib/env';
import { logger } from '@/lib/log';
import { prefs } from '@/lib/prefs';
import { useLang } from '@/lib/session';
import { call } from '@/lib/telephony';
import { useSos } from '@/sos/useSos';
import { BigButton, lineText, MicButton, Prompt, Tile, Tiles } from '@/ui/kit';
import { say, sayLines, stopSpeaking } from '@/voice/player';
import { useVoiceRecorder } from '@/voice/recorder';

type Phase = 'countdown' | 'card' | 'ask' | 'retry' | 'help';

/**
 * SOS (docs/user-flows.md §3). Rules and picture taps only: no LLM decides anything here.
 * countdown (5 s, pictures, mic, Stop) → send (server or SIM) → "what to tell 108" → call 108 →
 * "did you talk to them?" → Help is coming (ticks, first aid on a loop) → close.
 */
export default function Sos() {
  const lang = useLang();
  const params = useLocalSearchParams<{ cat?: string; resume?: string }>();
  const bundle = useMemo(() => prefs.cachedHome(), []);
  const sos = useSos(lang, bundle);
  const resumed = params.resume === '1' && !!sos.active;
  const [phase, setPhase] = useState<Phase>(resumed ? 'help' : 'countdown');
  const [cat, setCat] = useState<SosCategory>(resumed ? sos.active!.category : isSosCategory(params.cat) ? params.cat : 'other');

  const numbers: StateNumbers | null = useMemo(() => {
    try {
      return numbersFor((bundle?.mother.state ?? null) as StateCode | null, { enabled: env.demoMode, number: env.demoEmergencyNumber });
    } catch (e) {
      logger.error('sos', 'no emergency number', { error: String(e) });
      return null;
    }
  }, [bundle]);

  useEffect(() => () => stopSpeaking(), []);

  // Sending happens once, whatever triggered it (picture, voice, or the countdown ending).
  const send = (c: SosCategory) => {
    if (sos.active && !resumed && phase !== 'countdown') return;
    setCat(c);
    setPhase('card');
    void sos.start(c);
  };

  async function dial(number: string | null | undefined, label: string) {
    if (!number) return;
    const r = await call(number);
    logger.info('sos', `call ${label}: ${r}`);
    if (r === 'simulated') Alert.alert('Simulator', `A phone would now call ${number} (${label}).`);
    // If the dial itself failed, don't ask "did you talk to them?" — send her straight to try again.
    if (label === '108') setPhase(r === 'failed' ? 'retry' : 'ask');
  }

  return (
    <SafeAreaView style={[st.safe, phase === 'countdown' && { backgroundColor: colors.redFilled }]} edges={['top', 'bottom']}>
      {env.demoMode ? <Text style={[st.demo, phase === 'countdown' && st.demoOnRed]}>DEMO · calls go to the demo phone</Text> : null}
      {phase === 'countdown' ? (
        <Countdown lang={lang} preset={isSosCategory(params.cat) ? params.cat : null} onSend={send} onStop={() => {
          stopSpeaking();
          void say('sos.cancelled', lang);
          logger.info('sos', 'cancelled in countdown');
          router.back();
        }} />
      ) : (
        <ScrollView contentContainerStyle={st.body}>
          {phase === 'card' ? (
            <Card108 lang={lang} village={bundle?.mother.village ?? null} sending={sos.sending} offline={!!sos.active?.offline}
              number={numbers?.ambulance} onCall={() => void dial(numbers?.ambulance, '108')} onSkip={() => setPhase('help')} />
          ) : null}
          {phase === 'ask' ? (
            <AskCalled lang={lang} onYes={() => { sos.markCalled(); setPhase('help'); }} onNo={() => { setPhase('retry'); void say('sos.callAgain', lang); }} />
          ) : null}
          {phase === 'retry' ? (
            <>
              <Prompt text={lineText('sos.callAgain', lang)} mood="supportive" onReplay={() => void say('sos.callAgain', lang)} />
              <BigButton icon="📞" label={lineText('sos.callNumber', lang, { number: '108' })} onPress={() => void dial(numbers?.ambulance, '108')} />
              <BigButton kind="secondary" icon="🚑" label={lineText('sos.callNumber', lang, { number: '102' })} onPress={() => void dial(numbers?.maternalTransport, '102')} />
              {bundle?.asha ? <BigButton kind="secondary" icon="👩‍⚕️" label={`${lineText('asha.call', lang)} ${bundle.asha.name}`} onPress={() => void dial(bundle.asha!.phone, 'asha')} /> : null}
              <BigButton kind="quiet" label={lineText('ui.next', lang)} onPress={() => setPhase('help')} />
            </>
          ) : null}
          {phase === 'help' ? (
            <Help lang={lang} cat={cat} sos={sos} ashaName={sos.view?.asha?.name ?? bundle?.asha?.name ?? null}
              onCall108={() => void dial(numbers?.ambulance, '108 again')}
              onCallAsha={bundle?.asha ? () => void dial(bundle.asha!.phone, 'asha') : undefined}
              onClosed={() => router.replace('/home')} />
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

// ── 1. Countdown ────────────────────────────────────────────────────────────

function Countdown({ lang, preset, onSend, onStop }: { lang: ReturnType<typeof useLang>; preset: SosCategory | null; onSend: (c: SosCategory) => void; onStop: () => void }) {
  const [left, setLeft] = useState(SOS_COUNTDOWN_SECONDS);
  const [paused, setPaused] = useState(false);
  const [thinking, setThinking] = useState(false);
  const fired = useRef(false);
  const fire = (c: SosCategory) => { if (!fired.current) { fired.current = true; stopSpeaking(); onSend(c); } };

  useEffect(() => { void say('sos.countdown', lang); }, [lang]);
  useEffect(() => {
    if (paused) return;
    if (left <= 0) { fire(preset ?? 'other'); return; }
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left, paused]);

  // She can say what is happening instead of tapping. Any words at all mean: send now.
  const mic = useVoiceRecorder(async (rec) => {
    if (!rec) { fire(preset ?? 'other'); return; }
    setThinking(true);
    try {
      const { text } = await api.stt(rec.uri, lang);
      const c = dangerCategory(text, lang) ?? preset ?? 'other';
      logger.info('sos', 'spoken category', { category: c });
      fire(c);
    } catch {
      fire(preset ?? 'other');
    }
  });

  // Mic permission refused: the recorder never calls back, so un-pause and let the timer run on.
  useEffect(() => {
    if (mic.phase === 'denied') { setThinking(false); setPaused(false); }
  }, [mic.phase]);

  return (
    <View style={st.cd}>
      {/* Scrolls on small screens (360x640) so the mic and the pinned Stop are always reachable. */}
      <ScrollView contentContainerStyle={st.cdScroll} showsVerticalScrollIndicator={false}>
        <Text style={st.cdTitle}>{lineText('ui.sos', lang)}</Text>
        <Text style={st.cdCount} accessibilityLiveRegion="polite">{paused ? '…' : Math.max(left, 0)}</Text>
        <Text style={[st.cdText, scriptFontStyle(lang)]}>{lineText('sos.start', lang)}</Text>
        <View style={st.cdGrid}>
          {SOS_CATEGORIES.map((c) => (
            <Pressable key={c} onPress={() => fire(c)} style={({ pressed }) => [st.cdTile, preset === c && st.cdTileOn, pressed && { opacity: 0.8 }]}
              accessibilityRole="button" accessibilityLabel={lineText(`sos.cat.${c}`, lang)}>
              <Text style={st.cdIcon}>{SOS_ICON[c]}</Text>
              <Text style={[st.cdLabel, scriptFontStyle(lang)]} numberOfLines={3}>{lineText(`sos.cat.${c}`, lang)}</Text>
            </Pressable>
          ))}
        </View>
        <View style={st.cdRow}>
          <MicButton phase={thinking ? 'thinking' : mic.phase} level={mic.level} label="" onPress={() => {
            setPaused(true);
            stopSpeaking();
            void mic.start();
          }} />
        </View>
      </ScrollView>
      <Pressable onPress={onStop} style={({ pressed }) => [st.stop, pressed && { opacity: 0.85 }]} accessibilityRole="button" testID="sos-stop">
        <Text style={[st.stopText, scriptFontStyle(lang)]}>✋ {lineText('sos.stop', lang)}</Text>
      </Pressable>
    </View>
  );
}

// ── 2. What to tell 108, then call ──────────────────────────────────────────

function Card108({ lang, village, number, sending, offline, onCall, onSkip }: {
  lang: ReturnType<typeof useLang>; village: string | null; number?: string; sending: boolean; offline: boolean; onCall: () => void; onSkip: () => void;
}) {
  const lineId = village ? 'sos.say108.village' : 'sos.say108.generic';
  const p = village ? { village } : undefined;
  const dialled = useRef(false);
  // Read the spoken script ONCE on mount. Flipping offline must only update the banner below,
  // never restart the instructions mid-sentence. offlineRef captures the state at mount for the first line.
  const offlineAtMount = useRef(offline);
  useEffect(() => {
    // "I'm telling your family…", then what to say, then the call starts by itself.
    let alive = true;
    void sayLines([{ id: offlineAtMount.current ? 'sos.offline' : 'sos.sending' }, { id: lineId, params: p }, { id: 'sos.calling' }], lang).then(() => {
      if (alive && !dialled.current && number) { dialled.current = true; onCall(); }
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <View style={st.banner}>
        <Text style={st.bannerText}>{sending ? '⏳ ' : '✓ '}{lineText(offline ? 'sos.offline' : 'sos.sending', lang)}</Text>
      </View>
      <Prompt text={lineText(lineId, lang, p)} mood="supportive" onReplay={() => void say(lineId, lang, p)} />
      <Pressable onPress={() => { dialled.current = true; stopSpeaking(); onCall(); }} style={({ pressed }) => [st.call, pressed && { opacity: 0.85 }]}
        accessibilityRole="button" testID="sos-call108">
        <Text style={st.callText}>📞 {lineText('sos.callNumber', lang, { number: '108' })}</Text>
        {env.demoMode && number ? <Text style={st.callSub}>DEMO → {number}</Text> : null}
      </Pressable>
      <BigButton kind="quiet" label={lineText('ui.later', lang)} onPress={() => { dialled.current = true; stopSpeaking(); onSkip(); }} />
    </>
  );
}

// ── 3. Did you talk to them? ────────────────────────────────────────────────

function AskCalled({ lang, onYes, onNo }: { lang: ReturnType<typeof useLang>; onYes: () => void; onNo: () => void }) {
  useEffect(() => {
    // Ask when she is back from the phone call (or straight away if the call never left the app).
    if (AppState.currentState === 'active') void say('sos.calledAsk', lang);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void say('sos.calledAsk', lang); });
    return () => sub.remove();
  }, [lang]);
  return (
    <>
      <Prompt text={lineText('sos.calledAsk', lang)} onReplay={() => void say('sos.calledAsk', lang)} />
      <Tiles>
        <Tile icon="✅" label={lineText('common.yes', lang)} tone="yes" onPress={onYes} />
        <Tile icon="❌" label={lineText('common.no', lang)} tone="no" onPress={onNo} />
      </Tiles>
    </>
  );
}

// ── 4. Help is coming ───────────────────────────────────────────────────────

function Help({ lang, cat, sos, ashaName, onCall108, onCallAsha, onClosed }: {
  lang: ReturnType<typeof useLang>; cat: SosCategory; sos: ReturnType<typeof useSos>; ashaName: string | null;
  onCall108: () => void; onCallAsha?: () => void; onClosed: () => void;
}) {
  const aid = useMemo(() => aidLineIds(cat), [cat]);
  const [line, setLine] = useState(-1);
  const [looping, setLooping] = useState(true);
  const [confirmFalse, setConfirmFalse] = useState(false);
  const announced = useRef({ coming: false });
  const announcing = useRef(false); // true while the ASHA-ack announcement is playing: pause the loop
  const closing = useRef(false);    // guards against a double-tap on the close tiles

  // First aid on a loop until she stops it (pre-approved lines, never generated).
  useEffect(() => {
    if (!looping) { stopSpeaking(); setLine(-1); return; }
    let alive = true;
    const idle = () => new Promise((r) => setTimeout(r, 200));
    (async () => {
      await sayLines([{ id: 'sos.coming' }], lang);
      while (alive) {
        // Hold the loop while "ASHA is coming" is being announced, so it is never cut off.
        while (alive && announcing.current) await idle();
        if (!alive) break;
        await sayLines(aid.map((id) => ({ id })), lang, (i) => alive && setLine(i));
        if (!alive) break;
        await new Promise((r) => setTimeout(r, 4000));
        while (alive && announcing.current) await idle();
      }
    })();
    return () => { alive = false; };
  }, [looping, aid, lang]);

  // Her ASHA said "I'm going": tell her once, pausing the first-aid loop until it finishes.
  useEffect(() => {
    if (sos.ticks.ashaComing && !announced.current.coming) {
      announced.current.coming = true;
      announcing.current = true;
      void say(ashaName ? 'sos.ashaComing' : 'sos.ashaComing.generic', lang, ashaName ? { asha: ashaName } : undefined)
        .finally(() => { announcing.current = false; });
    }
  }, [sos.ticks.ashaComing]);

  const closeWith = async (outcome: 'reached_facility' | 'resolved_at_home' | 'false_alarm') => {
    if (closing.current) return;
    closing.current = true;
    setConfirmFalse(false);
    setLooping(false);
    stopSpeaking();
    await sos.close(outcome);
    await say(outcome === 'false_alarm' ? 'sos.close.mistakeSaid' : 'sos.close.hospitalSaid', lang);
    onClosed();
  };

  const tick = (ok: boolean, id: string, params?: Record<string, string>) => (
    <View style={st.tick} key={id}>
      <Text style={[st.tickMark, ok ? st.tickOk : st.tickWait]}>{ok ? '✓' : '…'}</Text>
      <Text style={[st.tickText, !ok && { color: colors.textMuted }]}>{lineText(id, lang, params)}</Text>
    </View>
  );

  return (
    <>
      <View style={st.helpHead}>
        <Text style={[st.helpTitle, scriptFontStyle(lang, { heading: true })]}>{SOS_ICON[cat]} {lineText('sos.coming', lang)}</Text>
      </View>
      <View style={st.card}>
        {sos.active?.called ? tick(true, 'sos.calledAmbulance') : null}
        {tick(sos.ticks.familyTold, 'sos.familyKnows')}
        {tick(sos.ticks.ashaTold, 'sos.ashaTold')}
        {sos.ticks.ashaComing
          ? tick(true, ashaName ? 'sos.ashaComing' : 'sos.ashaComing.generic', ashaName ? { asha: ashaName } : undefined)
          : tick(false, 'sos.waiting')}
        {sos.active?.offline ? <Text style={st.note}>{lineText('sos.willSync', lang)}</Text> : null}
        {sos.sim?.how === 'simulated' ? <Text style={st.note}>Simulator: {sos.sim.count} SIM SMS would be sent.</Text> : null}
      </View>

      <View style={st.card}>
        <View style={st.between}>
          <Text style={st.section}>{lineText('sos.firstAid', lang)}</Text>
          <Pressable onPress={() => setLooping((x) => !x)} style={st.loopBtn} accessibilityRole="button" accessibilityLabel={looping ? 'Stop' : lineText('ui.hear', lang)}>
            <Text style={st.loopText}>{looping ? '■' : '🔊'}</Text>
          </Pressable>
        </View>
        {aid.map((id, i) => (
          <Text key={id} style={[st.aid, scriptFontStyle(lang), i === line && st.aidOn]}>{i + 1}. {lineText(id, lang)}</Text>
        ))}
        <Text style={[st.aid, scriptFontStyle(lang), { marginTop: space.sm }]}>🎒 {lineText('sos.getReady', lang)}</Text>
      </View>

      <View style={st.rowBtns}>
        <View style={{ flex: 1 }}><BigButton icon="📞" label="108" onPress={onCall108} /></View>
        {onCallAsha ? <View style={{ flex: 1 }}><BigButton kind="secondary" icon="👩‍⚕️" label={ashaName ?? 'ASHA'} onPress={onCallAsha} /></View> : null}
      </View>

      <Text style={[st.section, { marginTop: space.lg }]}>{lineText('sos.close.ask', lang)}</Text>
      <Tiles columns={2}>
        <Tile icon="🏥" label={lineText('sos.close.hospital', lang)} lines={3} onPress={() => void closeWith('reached_facility')} />
        <Tile icon="🙂" label={lineText('sos.close.okay', lang)} lines={3} onPress={() => void closeWith('resolved_at_home')} />
        <Tile icon="🙏" label={lineText('sos.close.mistake', lang)} lines={3} onPress={() => setConfirmFalse(true)} />
      </Tiles>

      {/* A false alarm cancels help for everyone — always confirm it. */}
      <Modal visible={confirmFalse} transparent animationType="fade" onRequestClose={() => setConfirmFalse(false)}>
        <View style={st.confirmOverlay}>
          <View style={st.confirmBox}>
            <Text style={{ fontSize: 44, textAlign: 'center' }}>🙏</Text>
            <Text style={st.confirmTitle}>{lineText('sos.close.mistake', lang)}</Text>
            <BigButton label={lineText('common.yes', lang)} onPress={() => void closeWith('false_alarm')} />
            <BigButton kind="quiet" label={lineText('common.no', lang)} onPress={() => setConfirmFalse(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  body: { padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 },
  demo: { alignSelf: 'center', marginTop: 4, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 10, backgroundColor: colors.amberLight, color: colors.amberText, fontSize: 12, fontWeight: '700' },
  demoOnRed: { backgroundColor: 'rgba(255,255,255,0.2)', color: colors.white },

  cd: { flex: 1, paddingHorizontal: space.lg, paddingBottom: space.md },
  cdScroll: { gap: space.sm, paddingBottom: space.md },
  cdTitle: { color: colors.white, fontSize: 28, fontWeight: '700', textAlign: 'center', letterSpacing: 2, marginTop: space.sm },
  cdCount: { color: colors.white, fontSize: 72, fontWeight: '700', textAlign: 'center', lineHeight: 80 },
  cdText: { color: colors.white, fontSize: 20, fontWeight: '600', textAlign: 'center', marginBottom: space.md },
  cdGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.sm },
  cdTile: { width: '48.5%', minHeight: 96, backgroundColor: colors.white, borderRadius: radius.card, padding: space.sm, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: colors.white },
  cdTileOn: { borderColor: colors.navy },
  cdIcon: { fontSize: 34 },
  cdLabel: { fontSize: 16, fontWeight: '700', color: colors.navy, textAlign: 'center' },
  cdRow: { alignItems: 'center', marginTop: space.sm },
  stop: { marginTop: space.md, backgroundColor: colors.white, borderRadius: radius.xl, paddingVertical: 18, alignItems: 'center' },
  stopText: { fontSize: 22, fontWeight: '700', color: colors.redText },
  confirmOverlay: { flex: 1, backgroundColor: 'rgba(7,27,53,0.6)', justifyContent: 'center', padding: space.lg },
  confirmBox: { backgroundColor: colors.white, borderRadius: radius.xl, padding: space.xl, gap: space.md },
  confirmTitle: { fontSize: 22, fontWeight: '700', color: colors.navy, textAlign: 'center' },

  banner: { backgroundColor: colors.greenLight, borderRadius: radius.tile, padding: space.md },
  bannerText: { color: colors.greenText, fontSize: 17, fontWeight: '700' },
  call: { backgroundColor: colors.redFilled, borderRadius: radius.xl, paddingVertical: 22, alignItems: 'center' },
  callText: { color: colors.white, fontSize: 26, fontWeight: '700' },
  callSub: { color: colors.white, opacity: 0.85, fontSize: 13, marginTop: 2 },

  helpHead: { backgroundColor: colors.redFilled, borderRadius: radius.card, padding: space.lg },
  helpTitle: { color: colors.white, fontSize: 24, fontWeight: '700' },
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: space.lg, gap: space.sm },
  tick: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  tickMark: { width: 34, height: 34, borderRadius: 17, textAlign: 'center', lineHeight: 34, fontSize: 18, fontWeight: '700', overflow: 'hidden' },
  tickOk: { backgroundColor: colors.greenLight, color: colors.greenText },
  tickWait: { backgroundColor: colors.sand, color: colors.textMuted },
  tickText: { flex: 1, fontSize: 18, color: colors.navy, fontWeight: '600' },
  note: { fontSize: 14, color: colors.textMuted },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  section: { fontSize: 20, fontWeight: '700', color: colors.navy },
  loopBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
  loopText: { fontSize: 20 },
  aid: { fontSize: 18, color: colors.text, lineHeight: 26 },
  aidOn: { color: colors.navy, fontWeight: '700', backgroundColor: colors.amberLight, borderRadius: 6 },
  rowBtns: { flexDirection: 'row', gap: space.md },
});
