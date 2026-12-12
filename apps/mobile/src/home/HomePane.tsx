import {
  colors, DANGER_SIGNS_HOME, rupees, schemeText, space, typography, weekLineId,
  type HomeBundle, type HomeView, type LangCode, type MoneyItem, type PlanItem, type TimelineItem,
} from '@janani/shared';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '@/lib/api';
import { logger } from '@/lib/log';
import { lineText, Prompt, Tile, Tiles, toast } from '@/ui/kit';
import { say, sayLines, speakText, stopSpeaking } from '@/voice/player';
import { planValueText } from './PlanSheet';
import { Card, Chip, DOC_ICON, nextLine, OFFICE_ICON, p, Section, SmallButton, spokenDate } from './parts';

export type HomeActions = {
  checkupDone: (id: string) => Promise<void>;
  openPlan: (item: PlanItem) => void;
  danger: (sign: string) => void;
};

type Scheme = MoneyItem['scheme'];

export function HomePane({ b, v, lang, offline, actions }: { b: HomeBundle; v: HomeView; lang: LangCode; offline: boolean; actions: HomeActions }) {
  const [openScheme, setOpenScheme] = useState<string | null>(null);
  const [schemeModal, setSchemeModal] = useState<Scheme | null>(null);
  const g = v.gestation;
  const name = b.mother.sharedPhone ? '' : b.mother.name ?? '';

  return (
    <>
      {offline ? <Card tone="warm"><Text style={p.body}>📴 {lineText('home.offline', lang)}</Text></Card> : null}

      <Prompt small mood="happy" text={`${lineText('home.hello', lang, { name })}${g ? ` ${lineText('home.month', lang, { month: g.month })}` : ''}`}
        onReplay={() => void sayLines([{ id: 'home.hello', params: { name } }, ...(g ? [{ id: 'home.month', params: { month: g.month } }] : [])], lang)} />

      <BabyCard v={v} lang={lang} />
      <NextCard b={b} v={v} lang={lang} actions={actions} onScheme={setSchemeModal} />

      <Section id="home.section.plan" lang={lang} />
      <PlanCard v={v} lang={lang} onOpen={actions.openPlan} />

      <Section id="home.section.checkups" lang={lang} />
      <Timeline items={v.timeline} lang={lang} onDone={actions.checkupDone} />

      <Section id="home.section.money" lang={lang} />
      {v.money.map((m) => (
        <MoneyCard key={m.scheme.id} m={m} lang={lang} open={openScheme === m.scheme.id}
          onToggle={() => setOpenScheme(openScheme === m.scheme.id ? null : m.scheme.id)} />
      ))}

      <Section id="home.section.danger" lang={lang} />
      <DangerGrid lang={lang} onSign={actions.danger} />
      <View style={{ height: 24 }} />

      <SchemeModal scheme={schemeModal} lang={lang} onClose={() => { stopSpeaking(); setSchemeModal(null); }} />
    </>
  );
}

/** Full scheme details in a sheet, opened from the "Next" card so they are not stranded below the fold. */
function SchemeModal({ scheme, lang, onClose }: { scheme: Scheme | null; lang: LangCode; onClose: () => void }) {
  return (
    <Modal visible={!!scheme} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }}>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
          <Pressable onPress={onClose} style={{ alignSelf: 'flex-end' }} hitSlop={12} accessibilityRole="button" accessibilityLabel={lineText('ui.close', lang)}>
            <Text style={{ fontSize: 28, color: colors.textMuted }}>✕</Text>
          </Pressable>
          {scheme ? (
            <>
              <Text style={[p.body, { fontWeight: '700' }]}>{scheme.kind === 'service' ? '🆓' : scheme.kind === 'insurance' ? '💳' : '💰'} {schemeText(scheme, 'name', lang)}</Text>
              <SchemeDetails s={scheme} lang={lang} />
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function BabyCard({ v, lang }: { v: HomeView; lang: LangCode }) {
  const g = v.gestation;
  if (!g) return null;
  const id = weekLineId(g.weeks);
  return (
    <Card onPress={() => void say(id, lang)}>
      <Text style={p.section}>👶 {lineText('home.baby.title', lang)}</Text>
      <Text style={p.body}>{lineText(id, lang)}</Text>
      {v.approx ? <Chip label={`~ ${lineText('home.approx', lang)}`} tone="warn" /> : null}
    </Card>
  );
}

function NextCard({ b, v, lang, actions, onScheme }: {
  b: HomeBundle; v: HomeView; lang: LangCode; actions: HomeActions; onScheme: (s: Scheme) => void;
}) {
  const n = v.next;
  const line = nextLine(n, b, lang);
  const scheme = n.kind === 'scheme' ? v.money.find((m) => m.scheme.id === n.step.schemeId)?.scheme : undefined;
  const hear = async () => {
    stopSpeaking();
    await say(line.id, lang, line.params);
    if (scheme) await speakText(`${schemeText(scheme, 'say', lang)} ${schemeText(scheme, 'next', lang)}`, lang);
  };
  const icon = n.kind === 'checkup' ? (n.overdue ? '⏰' : '🩺') : n.kind === 'plan' ? '🧳' : n.kind === 'scheme' ? '💰' : '🌱';
  return (
    <Card tone={n.kind === 'checkup' && n.overdue ? 'alert' : 'warm'}>
      <Text style={p.meta}>{lineText('home.next.title', lang)}</Text>
      <View style={p.row}>
        <Text style={p.icon}>{icon}</Text>
        <Text style={[p.body, { flex: 1, fontWeight: '600' }]}>{lineText(line.id, lang, line.params)}</Text>
      </View>
      {scheme ? <Text style={p.body}>{schemeText(scheme, 'name', lang)}</Text> : null}
      <View style={[p.row, { justifyContent: 'flex-end' }]}>
        <SmallButton icon="🔊" label={lineText('ui.hear', lang)} onPress={() => void hear()} />
        {n.kind === 'checkup' ? <SmallButton kind="go" icon="✓" label={lineText('ui.done', lang)} onPress={() => void actions.checkupDone(n.checkup.id)} /> : null}
        {n.kind === 'plan' ? <SmallButton kind="go" label={lineText(`plan.item.${n.item}`, lang)} onPress={() => actions.openPlan(n.item)} /> : null}
        {scheme ? <SmallButton kind="go" icon="💰" label={lineText('money.take', lang)} onPress={() => onScheme(scheme)} /> : null}
      </View>
    </Card>
  );
}

const PLAN_ICON: Record<PlanItem, string> = { transport: '🚑', companion: '🤝', money: '💵', hospital: '🏥', bloodDonor: '🩸' };

function PlanCard({ v, lang, onOpen }: { v: HomeView; lang: LangCode; onOpen: (i: PlanItem) => void }) {
  return (
    <Card>
      {v.planDone ? <Text style={[p.body, { color: colors.greenText, fontWeight: '700' }]}>🎉 {lineText('home.planDone', lang)}</Text> : null}
      {v.plan.map((it) => (
        <Pressable key={it.item} onPress={() => onOpen(it.item)} style={[p.between, { minHeight: 48 }]} accessibilityRole="button">
          <View style={[p.row, { flex: 1 }]}>
            <Text style={p.icon}>{PLAN_ICON[it.item]}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[p.body, { fontWeight: '600' }]}>{lineText(`plan.item.${it.item}`, lang)}</Text>
              {it.value ? <Text style={p.meta} numberOfLines={1}>{planValueText(it.value, lang)}</Text> : null}
            </View>
          </View>
          <Chip label={lineText(`plan.status.${it.status}`, lang)} tone={it.status === 'confirmed' ? 'good' : it.status === 'pending' ? 'warn' : 'bad'} />
        </Pressable>
      ))}
    </Card>
  );
}

const STATE_TONE = { done: 'good', missed: 'bad', today: 'warn', next: 'info', later: 'plain' } as const;
const STATE_LINE = { done: 'checkup.status.done', missed: 'checkup.status.missed', today: 'checkup.status.today', next: 'checkup.status.next' } as const;

function Timeline({ items, lang, onDone }: { items: TimelineItem[]; lang: LangCode; onDone: (id: string) => Promise<void> }) {
  return (
    <Card>
      {items.map((t, i) => (
        <View key={t.key} style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ alignItems: 'center', width: 16 }}>
            <View style={{ width: 14, height: 14, borderRadius: 7, marginTop: 4,
              backgroundColor: t.state === 'done' ? colors.green : t.state === 'missed' ? colors.red : t.state === 'later' ? colors.sandDeep : colors.saffron }} />
            {i < items.length - 1 ? <View style={{ flex: 1, width: 2, backgroundColor: colors.sand }} /> : null}
          </View>
          <Pressable style={{ flex: 1, paddingBottom: space.md, gap: 4 }} onPress={() => void say(`checkup.${t.kind}`, lang)}>
            <View style={p.between}>
              <Text style={[p.body, { fontWeight: '600', flex: 1 }]}>{lineText(`checkup.${t.kind}`, lang)}</Text>
              {t.state !== 'later' ? <Chip label={lineText(STATE_LINE[t.state], lang)} tone={STATE_TONE[t.state]} /> : null}
            </View>
            <Text style={p.meta}>{spokenDate(t.date, lang)}{t.facilityName ? ` · ${t.facilityName}` : ''}</Text>
            {t.checkupId && (t.state === 'next' || t.state === 'today' || t.state === 'missed') ? (
              <View style={{ alignSelf: 'flex-start' }}>
                <SmallButton icon="✓" label={lineText('ui.done', lang)} onPress={() => void onDone(t.checkupId!)} />
              </View>
            ) : null}
          </Pressable>
        </View>
      ))}
    </Card>
  );
}

const MONEY_TONE = { eligible: 'good', maybe: 'warn', applied: 'info', received: 'good' } as const;

function MoneyCard({ m, lang, open, onToggle }: { m: MoneyItem; lang: LangCode; open: boolean; onToggle: () => void }) {
  const s = m.scheme;
  const amount = s.kind === 'service' ? lineText('money.free', lang) : s.amount ? lineText('money.upTo', lang, { amount: rupees(s.amount) }) : null;
  const hear = () => { stopSpeaking(); void speakText(`${schemeText(s, 'name', lang)}. ${schemeText(s, 'say', lang)} ${schemeText(s, 'next', lang)}`, lang); };
  return (
    <Card onPress={() => { onToggle(); if (!open) hear(); }}>
      <View style={p.between}>
        <Text style={[p.body, { fontWeight: '700', flex: 1 }]}>{s.kind === 'service' ? '🆓' : s.kind === 'insurance' ? '💳' : '💰'} {schemeText(s, 'name', lang)}</Text>
        {amount ? <Text style={{ ...typography.button, color: colors.greenText }}>{amount}</Text> : null}
      </View>
      <View style={p.row}>
        <Chip label={lineText(`money.status.${m.status}`, lang)} tone={MONEY_TONE[m.status]} />
      </View>
      {open ? <SchemeDetails s={s} lang={lang} /> : null}
    </Card>
  );
}

/** The expandable details of one scheme (say / next step / documents / where), reused inline and in the scheme sheet. */
function SchemeDetails({ s, lang }: { s: Scheme; lang: LangCode }) {
  const hear = () => { stopSpeaking(); void speakText(`${schemeText(s, 'name', lang)}. ${schemeText(s, 'say', lang)} ${schemeText(s, 'next', lang)}`, lang); };
  return (
    <View style={{ gap: space.sm }}>
      <Text style={p.body}>{schemeText(s, 'say', lang)}</Text>
      <Text style={[p.body, { fontWeight: '600' }]}>👉 {schemeText(s, 'next', lang)}</Text>
      <Text style={p.meta}>{lineText('money.take', lang)}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {s.documents.map((d) => (
          <Pressable key={d} onPress={() => void say(`doc.${d}`, lang)} style={{ width: 86, alignItems: 'center', gap: 2 }}>
            <Text style={{ fontSize: 30 }}>{DOC_ICON[d] ?? '📄'}</Text>
            <Text style={[p.meta, { textAlign: 'center' }]} numberOfLines={2}>{lineText(`doc.${d}`, lang)}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={p.meta}>{lineText('money.where', lang)}</Text>
      <Pressable onPress={() => void say(`office.${s.office}`, lang)} style={p.row}>
        <Text style={{ fontSize: 30 }}>{OFFICE_ICON[s.office] ?? '🏢'}</Text>
        <Text style={p.body}>{lineText(`office.${s.office}`, lang)}</Text>
      </Pressable>
      <View style={{ alignSelf: 'flex-end' }}><SmallButton icon="🔊" label={lineText('ui.hear', lang)} onPress={hear} /></View>
    </View>
  );
}

function DangerGrid({ lang, onSign }: { lang: LangCode; onSign: (sign: string) => void }) {
  return (
    <Card tone="alert">
      <Pressable onPress={() => void say('danger.grid.intro', lang)}>
        <Text style={[p.body, { color: colors.redText, fontWeight: '600' }]}>{lineText('danger.grid.intro', lang)}</Text>
      </Pressable>
      <Tiles columns={2}>
        {DANGER_SIGNS_HOME.map((d) => (
          <Tile key={d.id} icon={d.icon} label={lineText(`danger.sign.${d.id}`, lang)} tone="danger" lines={4} onPress={() => onSign(d.id)} />
        ))}
      </Tiles>
    </Card>
  );
}

/** Says why a Home action did not work (no internet, or something else). */
export function explainError(e: unknown, lang: LangCode, offlineLine = 'common.tryAgain'): void {
  const code = e instanceof ApiError ? e.code : String(e);
  logger.warn('app', 'home action failed', { code });
  const id = code === 'offline' || code === 'timeout' ? offlineLine : 'common.tryAgain';
  void say(id, lang);
  // Visible, not audio-only: low-literacy users still see that the action failed.
  toast(lineText(id, lang));
}
