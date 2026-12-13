import {
  colors, DANGER_SIGNS_HOME, gravidaOrdinalLabel, rchTypeFromGravida, rchTypeLabel,
  resolveAshaVisitLine, rupees, schemeText, space, typography, visitFieldLabel,
  type HomeBundle, type HomeView, type LangCode, type MoneyItem, type PlanItem,
} from '@janani/shared';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ApiError } from '@/lib/api';
import { logger } from '@/lib/log';
import { lineText, Prompt, Tile, Tiles, toast } from '@/ui/kit';
import { say, sayLines, speakText, stopSpeaking } from '@/voice/player';
import { planValueText } from './PlanSheet';
import { ashaNotifiedLine, Card, Chip, DOC_ICON, OFFICE_ICON, p, Section, SmallButton } from './parts';

export type HomeActions = {
  openPlan: (item: PlanItem) => void;
  danger: (sign: string) => void;
};

type Scheme = MoneyItem['scheme'];

export function HomePane({ b, v, lang, offline, actions }: { b: HomeBundle; v: HomeView; lang: LangCode; offline: boolean; actions: HomeActions }) {
  const [openScheme, setOpenScheme] = useState<string | null>(null);
  const g = v.gestation;
  const name = b.mother.sharedPhone ? '' : b.mother.name ?? '';

  return (
    <>
      {offline ? <Card tone="warm"><Text style={p.body}>📴 {lineText('home.offline', lang)}</Text></Card> : null}

      <Prompt small mood="happy" text={`${lineText('home.hello', lang, { name })}${g ? ` ${lineText('home.month', lang, { month: g.month })}` : ''}`}
        onReplay={() => void sayLines([{ id: 'home.hello', params: { name } }, ...(g ? [{ id: 'home.month', params: { month: g.month } }] : [])], lang)} />

      <AshaNotifiedCard b={b} lang={lang} />

      <Section id="home.section.plan" lang={lang} />
      <PlanCard v={v} lang={lang} onOpen={actions.openPlan} />

      <Section id="home.section.money" lang={lang} />
      {v.money.map((m) => (
        <MoneyCard key={m.scheme.id} m={m} lang={lang} open={openScheme === m.scheme.id}
          onToggle={() => setOpenScheme(openScheme === m.scheme.id ? null : m.scheme.id)} />
      ))}

      <Section id="home.section.danger" lang={lang} />
      <DangerGrid lang={lang} onSign={actions.danger} />
      <View style={{ height: 24 }} />
    </>
  );
}

function AshaNotifiedCard({ b, lang }: { b: HomeBundle; lang: LangCode }) {
  const isVerified = b.mother.status === 'verified';
  const statusLabel =
    resolveAshaVisitLine(isVerified ? 'visit.status.verified' : 'visit.status.pending', lang)?.text ??
    (isVerified ? 'Verified' : 'Pending ASHA visit');

  if (isVerified) {
    const banner =
      resolveAshaVisitLine('visit.mother.verifiedBanner', lang)?.text ??
      'Your ASHA has verified your visit and your care plan is now active.';
    const rchNumber = b.mother.rchNumber ?? null;
    const gravida = b.mother.gravida ?? (typeof b.mother.facts.gravida === 'number' ? b.mother.facts.gravida : null);
    const rchType = b.mother.rchType ?? (rchNumber && gravida ? rchTypeFromGravida(gravida) : null);
    const hospital = b.plan.hospital?.value ?? null;
    const primaryContact = b.contacts[0] ?? null;

    const hear = () => {
      stopSpeaking();
      void speakText(banner, lang);
    };

    return (
      <Card onPress={hear}>
        <View style={p.between}>
          <Text style={p.meta}>{lineText('home.section.asha', lang)}</Text>
          <Chip label={`✓ ${statusLabel}`} tone="good" />
        </View>
        <View style={p.row}>
          <Text style={p.icon}>👩‍⚕️</Text>
          <Text style={[p.body, { flex: 1, fontWeight: '600', color: colors.greenText }]}>{banner}</Text>
        </View>

        {rchNumber || hospital || primaryContact || gravida ? (
          <View style={{ gap: 6, paddingTop: 4, borderTopWidth: 1, borderTopColor: colors.sand }}>
            {rchNumber ? (
              <View style={p.between}>
                <Text style={p.meta}>{visitFieldLabel('rchNumber', lang)}</Text>
                <View style={p.row}>
                  <Text style={[p.body, { fontWeight: '700' }]}>{rchNumber}</Text>
                  {rchType ? <Chip label={rchTypeLabel(rchType, lang)} tone="good" /> : null}
                </View>
              </View>
            ) : null}
            {primaryContact ? (
              <View style={p.between}>
                <Text style={p.meta}>{visitFieldLabel('emergencyContactPhone', lang)}</Text>
                <Text style={[p.body, { fontWeight: '600', flex: 1, textAlign: 'right' }]} numberOfLines={1}>
                  {primaryContact.phone}
                </Text>
              </View>
            ) : null}
            {hospital ? (
              <View style={p.between}>
                <Text style={p.meta}>{visitFieldLabel('nearbyHospital', lang)}</Text>
                <Text style={[p.body, { fontWeight: '600', flex: 1, textAlign: 'right' }]} numberOfLines={2}>{hospital}</Text>
              </View>
            ) : null}
            {gravida ? (
              <View style={p.between}>
                <Text style={p.meta}>{visitFieldLabel('gravida', lang)}</Text>
                <Text style={[p.body, { fontWeight: '600' }]}>{gravidaOrdinalLabel(gravida, lang)}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={[p.row, { justifyContent: 'flex-end' }]}>
          <SmallButton icon="🔊" label={lineText('ui.hear', lang)} onPress={hear} />
        </View>
      </Card>
    );
  }

  const line = ashaNotifiedLine(b);
  const hear = () => {
    stopSpeaking();
    void say(line.id, lang, line.params);
  };
  return (
    <Card tone="warm" onPress={hear}>
      <View style={p.between}>
        <Text style={p.meta}>{lineText('home.section.asha', lang)}</Text>
        <Chip label={statusLabel} tone="warn" />
      </View>
      <View style={p.row}>
        <Text style={p.icon}>👩‍⚕️</Text>
        <Text style={[p.body, { flex: 1, fontWeight: '600' }]}>{lineText(line.id, lang, line.params)}</Text>
      </View>
      <View style={[p.row, { justifyContent: 'flex-end' }]}>
        <SmallButton icon="🔊" label={lineText('ui.hear', lang)} onPress={hear} />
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
