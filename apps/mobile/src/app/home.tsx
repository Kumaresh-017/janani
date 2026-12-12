import { briefingLines, colors, DANGER_SIGNS_HOME, radius, scriptFontStyle, shadow, space, touch, typography, type DangerSignId, type PlanItem } from '@janani/shared';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AshaPane } from '@/home/AshaPane';
import { explainError, HomePane } from '@/home/HomePane';
import { PapersPane } from '@/home/PapersPane';
import { nextLine } from '@/home/parts';
import { PlanSheet } from '@/home/PlanSheet';
import { useHome } from '@/home/useHome';
import { api } from '@/lib/api';
import { env } from '@/lib/env';
import { prefs } from '@/lib/prefs';
import { askSosPermissions } from '@/lib/telephony';
import { useLang, useSession } from '@/lib/session';
import { BigButton, lineText, Prompt, Toaster } from '@/ui/kit';
import { say, sayLines, stopSpeaking } from '@/voice/player';

type Tab = 'home' | 'asha' | 'papers';
const TABS: { id: Tab; icon: string; line: string }[] = [
  { id: 'home', icon: '🏠', line: 'tab.home' },
  { id: 'asha', icon: '👩‍⚕️', line: 'tab.asha' },
  { id: 'papers', icon: '📁', line: 'tab.papers' },
];

/** The mother's Home (docs/user-flows.md §2): Home · ASHA · My papers, with SOS always on screen. */
export default function Home() {
  const lang = useLang();
  const { signOut } = useSession();
  const { bundle, view, today, offline, loading, reload, accept, activeSos } = useHome();
  const [tab, setTab] = useState<Tab>('home');
  const [planItem, setPlanItem] = useState<PlanItem | null>(null);
  const [danger, setDanger] = useState<DangerSignId | null>(null);
  const [confirmCheckup, setConfirmCheckup] = useState<string | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const briefed = useRef(false);
  const taps = useRef(0) as { current: number } & { last: number };
  taps.last ??= 0;

  // Daily briefing: first open of the day, about 15 s. Never on a shared phone (it says her name).
  // The SOS SMS/CALL permission dialog is asked AFTER the briefing finishes, so the two never collide.
  useEffect(() => {
    if (!bundle || !view || briefed.current) return;
    briefed.current = true;
    const askPerms = () => {
      if (prefs.sosPermsAsked()) return;
      prefs.setSosPermsAsked();
      void askSosPermissions();
    };
    if (bundle.mother.sharedPhone || prefs.briefedOn() === today) { askPerms(); return; }
    prefs.setBriefedOn(today);
    void sayLines([...briefingLines(bundle, view), nextLine(view.next, bundle, lang)], lang).then(askPerms);
  }, [bundle, view, today, lang]);
  useEffect(() => () => stopSpeaking(), []);

  if (!bundle || !view) {
    return (
      <SafeAreaView style={st.safe}>
        <View style={st.center}>
          {loading ? <ActivityIndicator size="large" color={colors.saffron} /> : (
            <>
              <Prompt text={lineText(offline ? 'common.offline' : 'common.tryAgain', lang)} mood="supportive" />
              <BigButton label={lineText('ui.retry', lang)} onPress={() => void reload()} />
              {/* SOS must stay reachable even when Home failed to load. */}
              <Pressable onPress={() => { stopSpeaking(); router.push('/sos'); }} style={[st.sos, st.sosBig, { alignSelf: 'center' }]}
                accessibilityRole="button" accessibilityLabel="SOS" testID="sos">
                <Text style={st.sosText}>{lineText('ui.sos', lang)}</Text>
              </Pressable>
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  // Confirm with a custom modal (not a native Alert): a busy guard stops double submits.
  const checkupDone = async (id: string) => {
    void say('checkup.markDone', lang);
    setConfirmCheckup(id);
  };
  const confirmCheckupDone = async () => {
    if (confirmBusy || !confirmCheckup) return;
    setConfirmBusy(true);
    try {
      accept(await api.checkupDone(confirmCheckup));
      void say('home.checkupDone', lang);
      setConfirmCheckup(null);
    } catch (e) { explainError(e, lang); }
    finally { setConfirmBusy(false); }
  };

  const savePlan = async (item: PlanItem, status: 'pending' | 'confirmed', value: string) => {
    try {
      accept(await api.setPlan(item, status, value));
      setPlanItem(null);
      void say('common.saved', lang);
    } catch (e) { explainError(e, lang); }
  };

  const openDanger = (id: string) => {
    setDanger(id as DangerSignId);
    void say('danger.overlay', lang);
  };

  const sos = (cat?: string) => {
    stopSpeaking();
    setDanger(null);
    router.push(cat ? { pathname: '/sos', params: { cat } } : '/sos');
  };

  return (
    <SafeAreaView style={st.safe} edges={['top']}>
      <View style={st.top}>
        {/* Hidden: 5 quick taps on the name open the debug screen (docs/demo-scope.md). */}
        <Pressable onPress={() => { const n = Date.now(); taps.current = n - taps.last < 600 ? taps.current + 1 : 1; taps.last = n; if (taps.current >= 5) { taps.current = 0; router.push('/debug'); } }} accessibilityRole="header">
          <Text style={st.brand}>Janani</Text>
        </Pressable>
        {env.demoMode || env.debugTools ? (
          <Pressable onLongPress={() => router.push('/debug')} delayLongPress={1200} style={st.badge}>
            <Text style={st.badgeText}>{env.demoMode ? 'DEMO' : 'DEBUG'}</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView contentContainerStyle={st.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} />}>
        {activeSos ? (
          <Pressable onPress={() => router.push({ pathname: '/sos', params: { resume: '1' } })} style={st.sosBanner} accessibilityRole="button" testID="sos-resume">
            <Text style={st.sosBannerText}>🆘 {lineText('sos.backToHelp', lang)}</Text>
          </Pressable>
        ) : null}
        <View style={st.quick}>
          {([['ask', '🎙️', 'home.btn.ask'], ['chat', '💬', 'home.btn.chat'], ['checkin', '📞', 'home.btn.checkin']] as const).map(([to, icon, id]) => (
            <Pressable key={to} onPress={() => { stopSpeaking(); router.push(`/${to}`); }} style={({ pressed }) => [st.quickBtn, pressed && { opacity: 0.8 }]} accessibilityRole="button">
              <Text style={st.quickIcon}>{icon}</Text>
              <Text style={[st.quickText, scriptFontStyle(lang)]} numberOfLines={2}>{lineText(id, lang)}</Text>
            </Pressable>
          ))}
        </View>
        {tab === 'home' ? (
          <HomePane b={bundle} v={view} lang={lang} offline={offline} actions={{ checkupDone, openPlan: setPlanItem, danger: openDanger }} />
        ) : tab === 'asha' ? (
          <>
            <AshaPane b={bundle} lang={lang} />
            {env.demoMode || env.debugTools ? <BigButton kind="quiet" label="Sign out (testing)" onPress={async () => { await signOut(); router.replace('/'); }} /> : null}
          </>
        ) : (
          <PapersPane b={bundle} lang={lang} offline={offline} accept={accept} />
        )}
      </ScrollView>

      <SafeAreaView edges={['bottom']} style={st.tabs}>
        {TABS.map((t) => (
          <Pressable key={t.id} onPress={() => { setTab(t.id); void say(t.line, lang); }} style={st.tab} accessibilityRole="tab" accessibilityState={{ selected: tab === t.id }}>
            <Text style={[st.tabIcon, tab !== t.id && { opacity: 0.5 }]}>{t.icon}</Text>
            <Text style={[st.tabLabel, scriptFontStyle(lang), tab === t.id && { color: colors.navy, fontWeight: '700' }]}>{lineText(t.line, lang)}</Text>
          </Pressable>
        ))}
        {/* SOS: on every tab, in the bar itself, so it never covers what she is reading. */}
        <View style={st.sosSlot}>
          <Pressable onPress={() => sos()} style={({ pressed }) => [st.sos, pressed && { transform: [{ scale: 0.96 }] }]}
            accessibilityRole="button" accessibilityLabel="SOS" testID="sos">
            <Text style={st.sosText}>{lineText('ui.sos', lang)}</Text>
          </Pressable>
        </View>
      </SafeAreaView>

      <PlanSheet item={planItem} lang={lang} onClose={() => setPlanItem(null)} onSave={savePlan} />

      <Modal visible={!!confirmCheckup} transparent animationType="fade" onRequestClose={() => { if (!confirmBusy) setConfirmCheckup(null); }}>
        <View style={st.overlay}>
          <View style={st.confirmBox}>
            <Text style={{ fontSize: 44, textAlign: 'center' }}>🩺</Text>
            <Text style={[st.confirmTitle, scriptFontStyle(lang, { heading: true })]}>{lineText('checkup.markDone', lang)}</Text>
            <BigButton label={lineText('common.yes', lang)} busy={confirmBusy} onPress={() => void confirmCheckupDone()} />
            <BigButton kind="quiet" label={lineText('common.no', lang)} disabled={confirmBusy} onPress={() => setConfirmCheckup(null)} />
          </View>
        </View>
      </Modal>

      <Toaster />

      <Modal visible={!!danger} transparent animationType="fade" onRequestClose={() => setDanger(null)}>
        <View style={st.overlay}>
          <View style={st.dangerBox}>
            <Text style={{ fontSize: 56, textAlign: 'center' }}>{DANGER_SIGNS_HOME.find((d) => d.id === danger)?.icon}</Text>
            <Text style={[st.dangerTitle, scriptFontStyle(lang, { heading: true })]}>{danger ? lineText(`danger.sign.${danger}`, lang) : ''}</Text>
            <Pressable onPress={() => void say('danger.overlay', lang)}>
              <Text style={[st.dangerText, scriptFontStyle(lang)]}>{lineText('danger.overlay', lang)}</Text>
            </Pressable>
            <Pressable onPress={() => sos(DANGER_SIGNS_HOME.find((d) => d.id === danger)?.sos)} style={[st.sos, st.sosBig]} accessibilityRole="button" accessibilityLabel="SOS">
              <Text style={st.sosText}>{lineText('ui.sos', lang)}</Text>
            </Pressable>
            <BigButton kind="quiet" label={lineText('ui.close', lang)} onPress={() => { stopSpeaking(); setDanger(null); }} />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  center: { flex: 1, justifyContent: 'center', padding: space.lg, gap: space.lg },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.lg, minHeight: 40 },
  brand: { ...typography.h2, color: colors.saffronDeep },
  badge: { backgroundColor: colors.amberLight, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { ...typography.min, fontWeight: '700', color: colors.amberText },
  body: { padding: space.lg, paddingTop: space.xs, gap: space.md },
  quick: { flexDirection: 'row', gap: space.sm },
  quickBtn: { flex: 1, backgroundColor: colors.white, borderRadius: radius.card, padding: space.md, alignItems: 'center', gap: 4 },
  quickIcon: { fontSize: 28 },
  quickText: { fontSize: 15, fontWeight: '700', color: colors.navy, textAlign: 'center' },
  sosBanner: { backgroundColor: colors.redFilled, borderRadius: radius.card, padding: space.lg },
  sosBannerText: { color: colors.white, fontSize: 18, fontWeight: '700' },
  sosSlot: { width: touch.sos + 32, alignItems: 'center', marginLeft: space.sm },
  sos: {
    marginTop: -26, width: touch.sos + 8, height: touch.sos + 8, borderRadius: (touch.sos + 8) / 2,
    backgroundColor: colors.redFilled, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: colors.white, ...shadow.sos,
  },
  sosBig: { marginTop: 0, alignSelf: 'center', width: 120, height: 120, borderRadius: 60 },
  sosText: { color: colors.white, fontSize: 20, fontWeight: '700', letterSpacing: 1 },
  tabs: { flexDirection: 'row', backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.sand },
  tab: { flex: 1, alignItems: 'center', paddingTop: space.sm, paddingBottom: space.xs, minHeight: touch.min },
  tabIcon: { fontSize: 24 },
  tabLabel: { ...typography.meta, color: colors.textMuted },
  overlay: { flex: 1, backgroundColor: 'rgba(7,27,53,0.6)', justifyContent: 'center', padding: space.lg },
  dangerBox: { backgroundColor: colors.white, borderRadius: radius.xl, padding: space.xl, gap: space.lg },
  dangerTitle: { ...typography.h2, color: colors.redText, textAlign: 'center' },
  dangerText: { ...typography.body, fontSize: 17, color: colors.text, textAlign: 'center', lineHeight: 24 },
  confirmBox: { backgroundColor: colors.white, borderRadius: radius.xl, padding: space.xl, gap: space.md },
  confirmTitle: { ...typography.h2, color: colors.navy, textAlign: 'center' },
});
