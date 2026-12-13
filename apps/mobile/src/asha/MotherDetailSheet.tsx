import {
  colors, gravidaOrdinalLabel, headingFont, LANGS, radius, rchTypeFromGravida, rchTypeLabel,
  resolveAshaVisitLine, scriptFontStyle, shadow, space, t, visitFieldLabel, type LangCode, type RchType,
} from '@janani/shared';
import { router } from 'expo-router';
import * as Speech from 'expo-speech';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AshaVisitVerifyModal } from '@/asha/AshaVisitVerifyModal';
import { classifyRisk, dangerSignLabel, formatRelativeTime, formatShortDate, RISK_PALETTE } from '@/asha/risk';
import { api, type AshaMother, type AshaMotherSummary } from '@/lib/api';
import { call } from '@/lib/telephony';
import { FlaticonIcon, type FlaticonName } from '@/ui/FlaticonIcon';

const PLAN_ITEMS: { key: 'transport' | 'companion' | 'money' | 'hospital' | 'bloodDonor'; icon: FlaticonName; labelKey: 'asha.dash.transport' | 'asha.dash.companion' | 'asha.dash.money' | 'asha.dash.hospital' | 'asha.dash.donor' }[] = [
  { key: 'transport', icon: 'ambulance', labelKey: 'asha.dash.transport' },
  { key: 'companion', icon: 'user', labelKey: 'asha.dash.companion' },
  { key: 'money', icon: 'wallet', labelKey: 'asha.dash.money' },
  { key: 'hospital', icon: 'hospital', labelKey: 'asha.dash.hospital' },
  { key: 'bloodDonor', icon: 'heart', labelKey: 'asha.dash.donor' },
];

export function MotherDetailSheet({
  mother,
  lang,
  onClose,
  onUpdated,
  onToast,
}: {
  mother: AshaMotherSummary | null;
  lang: LangCode;
  onClose: () => void;
  onUpdated: () => void;
  onToast: (msg: string) => void;
}) {
  const [detail, setDetail] = useState<AshaMother | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showRchInput, setShowRchInput] = useState(false);
  const [rchValue, setRchValue] = useState('');
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!mother) return;
    setLoading(true);
    try {
      setDetail(await api.ashaMother(mother.id, lang));
    } catch {
      // Keep summary fallback visible even if detail fetch fails offline
    } finally {
      setLoading(false);
    }
  }, [mother, lang]);

  useEffect(() => {
    if (mother) {
      setDetail(null);
      setShowRchInput(false);
      setRchValue('');
      setPlayingIdx(null);
      void load();
    }
    return () => {
      Speech.stop();
    };
  }, [mother, load]);

  if (!mother) return null;

  const font = scriptFontStyle(lang);
  const risk = classifyRisk(mother, lang);
  const pal = RISK_PALETTE[risk.level];

  const primaryContact = detail?.emergencyContacts?.[0] ?? mother.primaryContact ?? null;
  const phone = detail?.phone ?? mother.phone ?? null;
  const waDigits = phone ? phone.replace(/[^0-9]/g, '') : null;
  const rchNumber = detail?.rchNumber ?? mother.rchNumber;
  const gravida = detail?.gravida ?? mother.gravida ?? null;
  const facts = (detail?.facts ?? {}) as Record<string, unknown>;
  const rchType: RchType | null =
    facts.rchType === 'new' || facts.rchType === 'existing'
      ? facts.rchType
      : mother.rchType ?? (rchNumber && gravida ? rchTypeFromGravida(gravida) : null);
  const isVerified = (detail?.bundle?.mother?.status ?? mother.status) === 'verified';
  const statusLabel =
    resolveAshaVisitLine(isVerified ? 'visit.status.verified' : 'visit.status.pending', lang)?.text ??
    (isVerified ? 'Verified' : 'Pending ASHA visit');
  const prevDelivery = typeof facts.prevDelivery === 'string' ? facts.prevDelivery : null;
  const conditions = Array.isArray(facts.conditions) ? (facts.conditions as string[]) : mother.conditions;

  const planMap = detail?.bundle?.plan ?? null;
  const planDoneCount = planMap
    ? PLAN_ITEMS.filter((p) => {
        const entry = planMap[p.key];
        return entry && (entry.status !== 'missing' || !!entry.value);
      }).length
    : mother.planCount;

  const voiceNotes = (detail?.visits ?? [])
    .filter((v) => v.summary?.text || v.note_text)
    .map((v) => ({
      at: v.visited_at,
      text: v.summary?.text ?? v.note_text ?? '',
    }));

  const saveRch = async () => {
    const trimmed = rchValue.trim();
    if (trimmed.length < 6 || busy) return;
    setBusy(true);
    try {
      await api.closer(mother.id, { kind: 'rch', number: trimmed });
      setShowRchInput(false);
      setRchValue('');
      await load();
      onUpdated();
      onToast(t('asha.dash.save', undefined, lang));
    } catch {
      onToast('Could not save RCH');
    } finally {
      setBusy(false);
    }
  };

  const markVisited = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api.closer(mother.id, { kind: 'visit' });
      await load();
      onUpdated();
      onToast(t('asha.dash.visited', undefined, lang));
    } catch {
      onToast('Could not save visit');
    } finally {
      setBusy(false);
    }
  };

  const togglePlayNote = (idx: number, text: string) => {
    if (playingIdx === idx) {
      Speech.stop();
      setPlayingIdx(null);
      return;
    }
    Speech.stop();
    setPlayingIdx(idx);
    Speech.speak(text, {
      language: LANGS[lang].deviceTts,
      onDone: () => setPlayingIdx((curr) => (curr === idx ? null : curr)),
      onStopped: () => setPlayingIdx((curr) => (curr === idx ? null : curr)),
      onError: () => setPlayingIdx((curr) => (curr === idx ? null : curr)),
    });
  };

  const openChat = () => {
    Speech.stop();
    onClose();
    router.push({ pathname: '/chat', params: { motherId: mother.id } });
  };

  const weeks = mother.weeks ?? (mother.month ? Math.round(mother.month * 4.3) : null);

  return (
    <Modal visible={!!mother} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={st.safe} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={st.scroll}>
          {/* Navy detail header */}
          <View style={st.dh}>
            <Pressable
              onPress={() => {
                Speech.stop();
                onClose();
              }}
              hitSlop={12}
              accessibilityRole="button"
              style={st.backBtn}
            >
              <FlaticonIcon name="angle-left" size={16} color={colors.white} />
              <Text style={st.backText}>{t('asha.dash.back', undefined, lang)}</Text>
            </Pressable>

            <Text style={[st.dhName, font]}>{mother.name ?? '—'}</Text>
            <Text style={[st.dhMeta, font]}>
              {mother.age ? `${mother.age} · ` : ''}
              {mother.village ?? ''}
              {phone ? ` · ${phone}` : ''}
            </Text>

            <View style={st.headerChips}>
              <View style={[st.riskChip, { backgroundColor: isVerified ? colors.greenLight : colors.amberLight }]}>
                <FlaticonIcon name={isVerified ? 'check' : 'time-quarter-past'} size={12} color={isVerified ? colors.greenText : colors.amberText} />
                <Text style={[st.riskChipText, { color: isVerified ? colors.greenText : colors.amberText }]}>
                  {statusLabel}
                </Text>
              </View>

              <View style={[st.riskChip, { backgroundColor: pal.chipBg }]}>
                <FlaticonIcon name={risk.level === 'green' ? 'check' : 'exclamation'} size={12} color={pal.chipText} />
                <Text style={[st.riskChipText, { color: pal.chipText }]}>
                  {t(`asha.dash.${risk.level}`, undefined, lang)} — {risk.reasons.join(' + ')}
                </Text>
              </View>
            </View>

            <View style={st.dhBtns}>
              {phone ? (
                <Pressable onPress={() => void call(phone)} style={[st.btn, st.btnSaffron]}>
                  <FlaticonIcon name="phone-call" size={15} color={colors.navy} />
                  <Text style={[st.btnText, { color: colors.navy }]} numberOfLines={1}>
                    {t('asha.dash.callMother', undefined, lang)}
                  </Text>
                </Pressable>
              ) : null}

              {primaryContact ? (
                <Pressable onPress={() => void call(primaryContact.phone)} style={[st.btn, st.btnOutline]}>
                  <FlaticonIcon name="phone-call" size={14} color={colors.white} />
                  <Text style={[st.btnText, { color: colors.white }]} numberOfLines={1}>
                    {'relation' in primaryContact && typeof primaryContact.relation === 'string' && primaryContact.relation
                      ? primaryContact.relation
                      : primaryContact.name}
                  </Text>
                </Pressable>
              ) : null}

              {waDigits ? (
                <Pressable
                  onPress={() => void Linking.openURL(`https://wa.me/${waDigits}`)}
                  style={[st.btn, st.btnOutline]}
                >
                  <Text style={[st.btnText, { color: colors.white }]} numberOfLines={1}>
                    {t('asha.dash.whatsapp', undefined, lang)}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable onPress={openChat} style={[st.btn, st.btnOutline]}>
                <FlaticonIcon name="comment" size={14} color={colors.white} />
                <Text style={[st.btnText, { color: colors.white }]} numberOfLines={1}>
                  {t('asha.dash.chat', undefined, lang)}
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={st.wrap}>
            {loading && !detail ? (
              <View style={st.loader}>
                <ActivityIndicator size="small" color={colors.navy} />
              </View>
            ) : null}

            {/* Pregnancy box */}
            <View style={st.box}>
              <Text style={[st.boxTitle, font]}>{t('asha.dash.pregnancy', undefined, lang)}</Text>
              <Kv
                label={t('asha.dash.month', undefined, lang)}
                value={
                  mother.month
                    ? `${mother.month}${weeks ? ` (${weeks} ${t('asha.dash.weeks', undefined, lang)})` : ''}`
                    : t('asha.dash.notShared', undefined, lang)
                }
              />
              <Kv label={t('asha.dash.edd', undefined, lang)} value={formatShortDate(mother.edd, lang)} />
              <Kv
                label={visitFieldLabel('gravida', lang)}
                value={
                  gravida
                    ? gravidaOrdinalLabel(gravida, lang)
                    : mother.firstPregnancy
                      ? t('asha.dash.yes', undefined, lang)
                      : t('asha.dash.no', undefined, lang)
                }
                last={mother.firstPregnancy || !prevDelivery}
              />
              {!mother.firstPregnancy && prevDelivery ? (
                <Kv
                  label={t('asha.dash.prevDelivery', undefined, lang)}
                  value={prevDelivery === 'cs' ? t('asha.dash.cs', undefined, lang) : t('asha.dash.normal', undefined, lang)}
                  last
                />
              ) : null}
            </View>

            {/* Registration box */}
            <View style={st.box}>
              <Text style={[st.boxTitle, font]}>{t('asha.dash.registration', undefined, lang)}</Text>
              {rchNumber ? (
                <View style={{ gap: 6 }}>
                  <Kv label={visitFieldLabel('rchNumber', lang)} value={rchNumber} last={!rchType} />
                  {rchType ? (
                    <View style={st.rchTypeRow}>
                      <View style={st.rchTypeBadge}>
                        <Text style={[st.rchTypeBadgeText, font]}>{rchTypeLabel(rchType, lang)}</Text>
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={{ gap: space.sm }}>
                  <Pressable
                    onPress={() => setShowRchInput((v) => !v)}
                    style={[st.notRegBtn]}
                  >
                    <Text style={st.notRegText}>{t('asha.dash.notReg', undefined, lang)}</Text>
                  </Pressable>
                  {showRchInput ? (
                    <View style={st.rchRow}>
                      <TextInput
                        value={rchValue}
                        onChangeText={setRchValue}
                        placeholder={t('asha.dash.rchPlaceholder', undefined, lang)}
                        placeholderTextColor={colors.textFaint}
                        style={st.rchInput}
                      />
                      <Pressable
                        onPress={() => void saveRch()}
                        disabled={rchValue.trim().length < 6 || busy}
                        style={[st.rchSave, (rchValue.trim().length < 6 || busy) && { backgroundColor: colors.disabledBg }]}
                      >
                        <Text style={[st.rchSaveText, (rchValue.trim().length < 6 || busy) && { color: colors.disabledText }]}>
                          {t('asha.dash.saveRch', undefined, lang)}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              )}
            </View>

            {/* Emergency Contact Number box */}
            {primaryContact ? (
              <View style={st.box}>
                <Text style={[st.boxTitle, font]}>{visitFieldLabel('emergencyContactPhone', lang)}</Text>
                <View style={st.contactCardRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[st.plLabel, font]}>{primaryContact.phone}</Text>
                  </View>
                  <Pressable
                    onPress={() => void call(primaryContact.phone)}
                    accessibilityRole="button"
                    style={st.contactCallBtn}
                  >
                    <FlaticonIcon name="phone-call" size={16} color={colors.green} />
                    <Text style={st.contactCallText}>{t('asha.call', undefined, lang)}</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Health box */}
            <View style={st.box}>
              <Text style={[st.boxTitle, font]}>
                {t('asha.dash.health', undefined, lang)}{' '}
                <Text style={st.boxTag}>· {t('asha.dash.reported', undefined, lang)}</Text>
              </Text>
              <Kv
                label={t('asha.dash.danger', undefined, lang)}
                value={
                  mother.dangerSigns.length > 0
                    ? mother.dangerSigns.map((s) => dangerSignLabel(s, lang)).join(', ')
                    : t('asha.dash.none', undefined, lang)
                }
                valueColor={mother.dangerSigns.length > 0 ? colors.redText : undefined}
              />
              <Kv
                label={t('asha.dash.conditions', undefined, lang)}
                value={conditions.length > 0 ? conditions.join(', ') : t('asha.dash.none', undefined, lang)}
              />
              <Kv label={t('asha.dash.lastCheckup', undefined, lang)} value={formatShortDate(mother.lastCheckupAt, lang)} />
              <Kv label={t('asha.dash.nextCheckup', undefined, lang)} value={formatShortDate(mother.nextCheckupAt, lang)} last />
            </View>

            {/* Birth plan box */}
            <View style={st.box}>
              <Text style={[st.boxTitle, font]}>
                {t('asha.dash.birthPlan', undefined, lang)} · {planDoneCount}/5
              </Text>
              {PLAN_ITEMS.map((item) => {
                const entry = planMap?.[item.key];
                const isSet = Boolean(entry && (entry.status !== 'missing' || entry.value));
                const val = entry?.value || (isSet ? t('asha.dash.yes', undefined, lang) : null);
                return (
                  <View key={item.key} style={st.plRow}>
                    <View style={[st.plIcon, { backgroundColor: isSet ? colors.green : colors.sandDeep }]}>
                      <FlaticonIcon name={item.icon} size={14} color={isSet ? colors.white : colors.textMuted} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[st.plLabel, font]}>{t(item.labelKey, undefined, lang)}</Text>
                      <Text style={[st.plVal, !val && { color: colors.textFaint }]}>
                        {val ?? t('asha.dash.notShared', undefined, lang)}
                      </Text>
                    </View>
                    {isSet ? <FlaticonIcon name="check-circle" size={16} color={colors.green} /> : null}
                  </View>
                );
              })}
            </View>

            {/* Voice notes from Janani */}
            <View style={st.box}>
              <Text style={[st.boxTitle, font]}>{t('asha.dash.voiceNotes', undefined, lang)}</Text>
              {voiceNotes.length > 0 ? (
                voiceNotes.map((n, idx) => (
                  <View key={`${n.at}-${idx}`} style={[st.vnRow, idx === voiceNotes.length - 1 && { borderBottomWidth: 0 }]}>
                    <Pressable
                      onPress={() => togglePlayNote(idx, n.text)}
                      accessibilityRole="button"
                      style={st.playBtn}
                    >
                      <FlaticonIcon
                        name={playingIdx === idx ? 'pause' : 'play'}
                        size={14}
                        color={colors.navy}
                      />
                    </Pressable>
                    <View style={{ flex: 1 }}>
                      <Text style={st.vnTime}>{formatRelativeTime(n.at, lang)}</Text>
                      <Text style={[st.vnText, font]}>{n.text}</Text>
                    </View>
                  </View>
                ))
              ) : (
                <Text style={st.emptyText}>{t('asha.dash.none', undefined, lang)}</Text>
              )}
            </View>

            {/* Activity timeline */}
            <View style={st.box}>
              <Text style={[st.boxTitle, font]}>{t('asha.dash.timeline', undefined, lang)}</Text>
              <View style={st.tl}>
                {voiceNotes.map((n, idx) => (
                  <View key={`tl-${idx}`} style={st.tlItem}>
                    <View style={st.tlDot} />
                    <Text style={[st.tlText, font]}>
                      {formatRelativeTime(n.at, lang)} — {n.text}
                    </Text>
                  </View>
                ))}
                <View style={st.tlItem}>
                  <View style={st.tlDot} />
                  <Text style={[st.tlText, font]}>{t('asha.dash.onboarded', undefined, lang)}</Text>
                </View>
              </View>
            </View>

            <Text style={st.disclaimer}>{t('asha.dash.noAdvice', undefined, lang)}</Text>
          </View>
        </ScrollView>

        {/* Sticky bottom actions */}
        <View style={st.sticky}>
          <Pressable
            onPress={() => void markVisited()}
            disabled={busy}
            style={({ pressed }) => [st.stickyBtn, st.btnSaffron, pressed && { opacity: 0.85 }]}
          >
            <FlaticonIcon name="check" size={16} color={colors.navy} />
            <Text style={[st.btnText, { color: colors.navy }]}>{t('asha.dash.markVisited', undefined, lang)}</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              Speech.stop();
              setShowVerifyModal(true);
            }}
            disabled={busy}
            style={({ pressed }) => [st.stickyBtn, st.btnGhost, pressed && { opacity: 0.85 }]}
          >
            <FlaticonIcon name="plus" size={15} color={colors.navy} />
            <Text style={[st.btnText, { color: colors.navy }]}>{t('asha.dash.addMeetingNotes', undefined, lang)}</Text>
          </Pressable>
        </View>

        {/* Voice-first ASHA first-visit verification modal */}
        <AshaVisitVerifyModal
          visible={showVerifyModal}
          mother={mother}
          lang={lang}
          initialValues={{
            rchNumber: rchNumber ?? null,
            emergencyContactName: primaryContact?.name ?? null,
            emergencyContactPhone: primaryContact?.phone ?? null,
            nearbyHospital: planMap?.hospital?.value ?? mother.nearbyHospital ?? null,
            gravida,
          }}
          onClose={() => setShowVerifyModal(false)}
          onVerified={() => {
            void load();
            onUpdated();
            onToast(resolveAshaVisitLine('visit.status.verified', lang)?.text ?? 'Verified');
          }}
          onToast={onToast}
        />
      </SafeAreaView>
    </Modal>
  );
}

function Kv({
  label,
  value,
  valueColor,
  last,
}: {
  label: string;
  value: string;
  valueColor?: string;
  last?: boolean;
}) {
  return (
    <View style={[st.kv, last && { borderBottomWidth: 0 }]}>
      <Text style={st.kvLabel}>{label}</Text>
      <Text style={[st.kvVal, valueColor ? { color: valueColor } : null]}>{value}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  scroll: { paddingBottom: 92 },
  dh: {
    backgroundColor: colors.navy,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 20,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
    alignSelf: 'flex-start',
  },
  backText: { color: colors.white, fontSize: 15, fontWeight: '600' },
  dhName: { fontFamily: headingFont, fontSize: 24, fontWeight: '700', color: colors.white },
  dhMeta: { color: 'rgba(255,255,255,0.8)', fontSize: 14, marginTop: 2 },
  headerChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  riskChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  rchTypeRow: { flexDirection: 'row', justifyContent: 'flex-end' },
  rchTypeBadge: {
    backgroundColor: colors.greenLight,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 20,
  },
  rchTypeBadgeText: { fontSize: 12, fontWeight: '700', color: colors.greenText },
  contactCardRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  contactCallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.greenLight,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  contactCallText: { fontSize: 13, fontWeight: '700', color: colors.greenText },
  riskChipText: { fontSize: 12, fontWeight: '700' },
  dhBtns: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  btn: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flexGrow: 1,
    minWidth: '30%',
  },
  btnSaffron: { backgroundColor: colors.saffron },
  btnOutline: { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.75)', backgroundColor: 'transparent' },
  btnGhost: { backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.sandDeep },
  btnText: { fontSize: 14, fontWeight: '700' },
  wrap: { padding: space.lg },
  loader: { paddingVertical: space.md, alignItems: 'center' },
  box: {
    backgroundColor: colors.white,
    borderRadius: radius.tile,
    padding: 15,
    marginBottom: space.md,
    ...shadow.card,
  },
  boxTitle: { fontFamily: headingFont, fontSize: 16, fontWeight: '700', color: colors.navy, marginBottom: 8 },
  boxTag: { fontSize: 12, fontWeight: '400', color: colors.textMuted },
  kv: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: colors.sand,
  },
  kvLabel: { fontSize: 14, color: colors.textMuted, flexShrink: 0 },
  kvVal: { fontSize: 14, fontWeight: '600', color: colors.navy, textAlign: 'right', flex: 1 },
  notRegBtn: {
    backgroundColor: colors.redLight,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  notRegText: { color: colors.redText, fontWeight: '700', fontSize: 14, textAlign: 'center' },
  rchRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  rchInput: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1.5,
    borderColor: colors.sandDeep,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 15,
    color: colors.navy,
    backgroundColor: colors.cream,
  },
  rchSave: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: colors.saffron,
    justifyContent: 'center',
  },
  rchSaveText: { fontWeight: '700', color: colors.navy, fontSize: 14 },
  plRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  plIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  plLabel: { fontSize: 14, fontWeight: '700', color: colors.navy },
  plVal: { fontSize: 13, color: colors.textMuted },
  vnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.sand,
  },
  playBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.saffron,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  vnTime: { fontSize: 12, color: colors.textMuted },
  vnText: { fontSize: 14, color: colors.navy, marginTop: 1 },
  emptyText: { fontSize: 13, color: colors.textFaint },
  tl: { borderLeftWidth: 2, borderLeftColor: colors.sandDeep, marginLeft: 6, paddingLeft: 14 },
  tlItem: { position: 'relative', paddingVertical: 5 },
  tlDot: {
    position: 'absolute',
    left: -20,
    top: 10,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.saffron,
  },
  tlText: { fontSize: 14, color: colors.text },
  disclaimer: { fontSize: 12, color: colors.textMuted, textAlign: 'center', marginVertical: 8 },
  sticky: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.white,
    paddingHorizontal: space.lg,
    paddingVertical: 12,
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.sand,
  },
  stickyBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  noteBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(12,45,85,0.45)',
    justifyContent: 'center',
    padding: space.xl,
  },
  noteBox: {
    backgroundColor: colors.white,
    borderRadius: radius.card,
    padding: space.lg,
    gap: space.md,
  },
  noteInput: {
    minHeight: 96,
    borderWidth: 1.5,
    borderColor: colors.sandDeep,
    borderRadius: 14,
    padding: 12,
    fontSize: 15,
    color: colors.navy,
    textAlignVertical: 'top',
    backgroundColor: colors.cream,
  },
  noteActions: { flexDirection: 'row', gap: 10 },
});
