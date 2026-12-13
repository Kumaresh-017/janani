import { colors, headingFont, LANGS, radius, scriptFontStyle, shadow, space, t, type LangCode } from '@janani/shared';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AshaHeader, HARDCODED_ASHA, LanguagePickerModal } from '@/asha/AshaHeader';
import { MotherCard } from '@/asha/MotherCard';
import { MotherDetailSheet } from '@/asha/MotherDetailSheet';
import { classifyRisk, dangerSignLabel, daysUntil, formatRelativeTime, sortMothers } from '@/asha/risk';
import { Loading } from '@/asha/ui';
import { api, type AlertRow, type AshaToday } from '@/lib/api';
import { env } from '@/lib/env';
import { logger } from '@/lib/log';
import { listenForTaps, registerPush } from '@/lib/push';
import { useLang, useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { call } from '@/lib/telephony';
import { FlaticonIcon, type FlaticonName } from '@/ui/FlaticonIcon';

type Tab = 'today' | 'mothers' | 'alerts' | 'profile';
type Filter = 'all' | 'red' | 'amber' | 'green' | 'norch' | 'due' | 'first';

/** Reconstructed ASHA Homepage: 4-tab dashboard (Today, Mothers, Alerts, Profile) + Mother Detail Sheet. */
export default function AshaDashboardScreen() {
  const { setLang, signOut } = useSession();
  const { home } = useLocalSearchParams<{ home?: string }>();
  const lang = useLang();
  const font = scriptFontStyle(lang);

  const [data, setData] = useState<AshaToday | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('today');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [selectedMotherId, setSelectedMotherId] = useState<string | null>(null);
  const [handledIds, setHandledIds] = useState<Record<string, boolean>>({});
  const [langModalOpen, setLangModalOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Pulsing SOS dot animation
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), 1800);
  }, []);

  const load = useCallback(async () => {
    try {
      setData(await api.ashaToday(lang));
    } catch (e) {
      logger.warn('net', 'asha today failed', { error: String(e) });
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    if (home) {
      setTab('today');
      setSelectedMotherId(null);
    }
  }, [home]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab !== 'today') {
        setTab('today');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [tab]);

  useEffect(() => {
    void registerPush();
    return listenForTaps();
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(load, 4000);
      return () => clearInterval(timer);
    }, [load]),
  );

  useEffect(() => {
    if (!supabase) return;
    const sb = supabase;
    const ch = sb
      .channel('asha:live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, () => {
        void load();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mothers' }, () => {
        void load();
      })
      .subscribe();
    return () => {
      void sb.removeChannel(ch);
    };
  }, [load]);

  const ashaName = data?.asha?.name || HARDCODED_ASHA.name;
  const ashaArea = HARDCODED_ASHA.area;
  const unreadByMother = useMemo(() => {
    const map = new Map<string, number>();
    for (const u of data?.unreadChats ?? []) map.set(u.motherId, u.unread ?? 1);
    return map;
  }, [data?.unreadChats]);
  const mothers = useMemo(() => sortMothers(data?.mothers ?? [], lang), [data?.mothers, lang]);
  const selectedMother = useMemo(
    () => (selectedMotherId ? mothers.find((m) => m.id === selectedMotherId) ?? null : null),
    [mothers, selectedMotherId],
  );

  const alertsList = useMemo<AlertRow[]>(() => {
    if (data?.allAlerts) return data.allAlerts;
    return [...(data?.emergencies ?? []), ...(data?.otherAlerts ?? [])];
  }, [data]);

  const urgentAlertCount = useMemo(
    () => alertsList.filter((a) => !handledIds[a.id] && (a.severity === 'urgent' || a.type === 'sos' || a.type === 'danger_sign')).length,
    [alertsList, handledIds],
  );

  const sosMother = useMemo(() => mothers.find((m) => m.hasActiveSos) ?? null, [mothers]);

  const counts = useMemo(() => {
    let sos = 0;
    let high = 0;
    let visit = 0;
    let due30 = 0;
    for (const m of mothers) {
      if (m.hasActiveSos) sos += 1;
      const lvl = classifyRisk(m, lang).level;
      if (lvl === 'red') high += 1;
      if (lvl === 'amber') visit += 1;
      const d = daysUntil(m.edd);
      if (d !== null && d <= 30) due30 += 1;
    }
    return { sos, high, visit, due30 };
  }, [mothers, lang]);

  const visitFirstMothers = useMemo(
    () => mothers.filter((m) => classifyRisk(m, lang).level !== 'green'),
    [mothers, lang],
  );

  const filteredMothers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mothers.filter((m) => {
      const lvl = classifyRisk(m, lang).level;
      const matchFilter =
        filter === 'all' ||
        filter === lvl ||
        (filter === 'norch' && m.rchStatus === 'none') ||
        (filter === 'due' && (daysUntil(m.edd) ?? 9999) <= 30) ||
        (filter === 'first' && m.firstPregnancy);
      if (!matchFilter) return false;
      if (!q) return true;
      return `${m.name ?? ''} ${m.village ?? ''} ${m.phone ?? ''}`.toLowerCase().includes(q);
    });
  }, [mothers, filter, query, lang]);

  const goToMothersWithFilter = (nextFilter: Filter) => {
    setFilter(nextFilter);
    setTab('mothers');
  };

  const handleMarkAlertDone = async (alert: AlertRow) => {
    setHandledIds((prev) => ({ ...prev, [alert.id]: true }));
    showToast(t('asha.dash.handled', undefined, lang));
    try {
      await api.closer(alert.mother_id, { kind: 'alert', alertId: alert.id });
      void load();
    } catch {
      setHandledIds((prev) => {
        const next = { ...prev };
        delete next[alert.id];
        return next;
      });
    }
  };

  const ambulance = env.demoMode && env.demoEmergencyNumber ? env.demoEmergencyNumber : '108';

  if (loading && !data) {
    return (
      <SafeAreaView style={st.safe} edges={['top']}>
        <Loading />
      </SafeAreaView>
    );
  }

  const headerTitle =
    tab === 'today'
      ? t('asha.dash.hello', { name: ashaName }, lang)
      : tab === 'mothers'
        ? t('asha.dash.mothers', undefined, lang)
        : tab === 'alerts'
          ? t('asha.dash.alerts', undefined, lang)
          : t('asha.dash.profile', undefined, lang);

  return (
    <SafeAreaView style={st.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={st.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.navy}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        <AshaHeader
          title={headerTitle}
          area={ashaArea}
          lang={lang}
          onOpenLangPicker={() => setLangModalOpen(true)}
          onBack={tab !== 'today' ? () => setTab('today') : undefined}
        />

        <View style={st.wrap}>
          {/* ── TODAY TAB ── */}
          {tab === 'today' ? (
            <>
              {sosMother ? (
                <Pressable
                  onPress={() =>
                    sosMother.activeSosId
                      ? router.push({ pathname: '/asha-sos', params: { id: sosMother.activeSosId } })
                      : setSelectedMotherId(sosMother.id)
                  }
                  style={st.sosCard}
                >
                  <View style={st.sosRow}>
                    <Animated.View
                      style={[
                        st.sosDot,
                        {
                          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }],
                          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.45] }),
                        },
                      ]}
                    />
                    <Text style={[st.sosTitle, font]} numberOfLines={1}>
                      SOS · {sosMother.name ?? '—'}
                      {sosMother.village ? `, ${sosMother.village}` : ''}
                    </Text>
                  </View>
                  <Text style={[st.sosSub, font]}>
                    {classifyRisk(sosMother, lang).reasons.join(' + ')}
                    {sosMother.activeSosAt ? ` · ${formatRelativeTime(sosMother.activeSosAt, lang)}` : ''}
                  </Text>
                  <View style={st.sosBtns}>
                    {sosMother.phone ? (
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation();
                          void call(sosMother.phone!);
                        }}
                        style={[st.btn, st.btnWhite]}
                      >
                        <FlaticonIcon name="phone-call" size={16} color={colors.redFilled} />
                        <Text style={[st.btnText, { color: colors.redFilled }]}>
                          {t('asha.dash.callNow', undefined, lang)}
                        </Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        void call(ambulance);
                      }}
                      style={[st.btn, st.btnOutlineWhite]}
                    >
                      <FlaticonIcon name="ambulance" size={16} color={colors.white} />
                      <Text style={[st.btnText, { color: colors.white }]}>
                        {t('asha.dash.callAmb', undefined, lang)}
                      </Text>
                    </Pressable>
                  </View>
                </Pressable>
              ) : (
                <View style={st.calmBanner}>
                  <FlaticonIcon name="check-circle" size={18} color={colors.green} />
                  <Text style={[st.calmText, font]}>{t('asha.dash.noEmerg', undefined, lang)}</Text>
                </View>
              )}

              {/* 2x2 KPI Tiles */}
              <View style={st.tiles}>
                <KpiTile
                  count={counts.sos}
                  label={t('asha.dash.sos', undefined, lang)}
                  accent={colors.red}
                  onPress={() => goToMothersWithFilter('red')}
                />
                <KpiTile
                  count={counts.high}
                  label={t('asha.dash.highRisk', undefined, lang)}
                  accent={colors.red}
                  onPress={() => goToMothersWithFilter('red')}
                />
                <KpiTile
                  count={counts.visit}
                  label={t('asha.dash.needsVisit', undefined, lang)}
                  accent={colors.saffron}
                  onPress={() => goToMothersWithFilter('amber')}
                />
                <KpiTile
                  count={counts.due30}
                  label={t('asha.dash.due30', undefined, lang)}
                  accent={colors.navy}
                  onPress={() => goToMothersWithFilter('due')}
                />
              </View>

              <Text style={[st.secTitle, font]}>{t('asha.dash.visitFirst', undefined, lang)}</Text>
              {visitFirstMothers.length > 0 ? (
                visitFirstMothers.map((m) => (
                  <MotherCard
                    key={m.id}
                    mother={m}
                    lang={lang}
                    unreadCount={unreadByMother.get(m.id) ?? 0}
                    onChat={() => router.push({ pathname: '/chat', params: { motherId: m.id } })}
                    onPress={() => setSelectedMotherId(m.id)}
                  />
                ))
              ) : (
                <Text style={st.emptyNote}>{t('asha.dash.allWell', undefined, lang)}</Text>
              )}
            </>
          ) : null}

          {/* ── MOTHERS TAB ── */}
          {tab === 'mothers' ? (
            <>
              <View style={st.searchRow}>
                <View style={st.searchWrap}>
                  <FlaticonIcon name="search" size={16} color={colors.textMuted} />
                  <TextInput
                    value={query}
                    onChangeText={setQuery}
                    placeholder={t('asha.dash.search', undefined, lang)}
                    placeholderTextColor={colors.textFaint}
                    style={[st.searchInput, font]}
                  />
                </View>
                <Pressable
                  onPress={() => router.push('/asha-add')}
                  accessibilityRole="button"
                  accessibilityLabel={t('asha.dash.addMother', undefined, lang)}
                  style={({ pressed }) => [st.addBtn, pressed && { opacity: 0.85 }]}
                >
                  <FlaticonIcon name="plus" size={18} color={colors.navy} />
                </Pressable>
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.filters}>
                {(
                  [
                    ['all', 'asha.dash.all'],
                    ['red', 'asha.dash.red'],
                    ['amber', 'asha.dash.amber'],
                    ['green', 'asha.dash.green'],
                    ['norch', 'asha.dash.noRch'],
                    ['due', 'asha.dash.due30'],
                    ['first', 'asha.dash.firstPreg'],
                  ] as const
                ).map(([key, labelKey]) => {
                  const active = filter === key;
                  return (
                    <Pressable
                      key={key}
                      onPress={() => setFilter(key)}
                      style={[st.filterPill, active && st.filterPillOn]}
                    >
                      <Text style={[st.filterText, active && { color: colors.white }]}>
                        {t(labelKey, undefined, lang)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {filteredMothers.length > 0 ? (
                filteredMothers.map((m) => (
                  <MotherCard
                    key={m.id}
                    mother={m}
                    lang={lang}
                    unreadCount={unreadByMother.get(m.id) ?? 0}
                    onChat={() => router.push({ pathname: '/chat', params: { motherId: m.id } })}
                    onPress={() => setSelectedMotherId(m.id)}
                  />
                ))
              ) : (
                <Text style={st.emptyNote}>{t('asha.dash.noMatch', undefined, lang)}</Text>
              )}
            </>
          ) : null}

          {/* ── ALERTS TAB ── */}
          {tab === 'alerts' ? (
            alertsList.length > 0 ? (
              alertsList.map((al) => {
                const done = !!handledIds[al.id];
                const accent =
                  al.type === 'sos' || al.type === 'danger_sign' || al.severity === 'urgent'
                    ? colors.red
                    : al.severity === 'warn' || al.type === 'missed_checkup'
                      ? colors.saffron
                      : al.payload?.reason === 'planDone'
                        ? colors.green
                        : colors.navy;
                const reasonText = alertDescription(al, lang);
                const motherObj = mothers.find((m) => m.id === al.mother_id);
                const phone = al.phone ?? motherObj?.phone ?? null;
                return (
                  <View key={al.id} style={[st.alertCard, { borderLeftColor: accent }, done && { opacity: 0.45 }]}>
                    <Pressable onPress={() => setSelectedMotherId(al.mother_id)}>
                      <Text style={[st.alertName, font]}>
                        {al.name ?? motherObj?.name ?? '—'}
                        <Text style={st.alertMeta}>
                          {(al.village ?? motherObj?.village) ? ` · ${al.village ?? motherObj?.village}` : ''}
                          {' · '}
                          {formatRelativeTime(al.created_at, lang)}
                        </Text>
                      </Text>
                      <Text style={[st.alertWhy, font, { color: accent }]}>{reasonText}</Text>
                    </Pressable>
                    <View style={st.alertBtns}>
                      {phone ? (
                        <Pressable onPress={() => void call(phone)} style={[st.alertBtn, st.btnGhost]}>
                          <FlaticonIcon name="phone-call" size={14} color={colors.navy} />
                          <Text style={[st.alertBtnText, { color: colors.navy }]}>{t('asha.call', undefined, lang)}</Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        onPress={() => void handleMarkAlertDone(al)}
                        disabled={done}
                        style={[st.alertBtn, st.btnSaffron]}
                      >
                        <Text style={[st.alertBtnText, { color: colors.navy }]}>
                          {t('asha.dash.markHandled', undefined, lang)}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })
            ) : (
              <Text style={st.emptyNote}>{t('asha.dash.noAlerts', undefined, lang)}</Text>
            )
          ) : null}

          {/* ── PROFILE TAB ── */}
          {tab === 'profile' ? (
            <>
              <View style={st.profTop}>
                <View style={st.profAvatar}>
                  <Text style={st.profAvatarText}>{ashaName.slice(0, 1).toUpperCase()}</Text>
                </View>
                <Text style={st.profName}>{ashaName}</Text>
                <Text style={st.profSub}>ASHA</Text>
              </View>

              <View style={st.profBox}>
                <View style={st.kv}>
                  <Text style={st.kvLabel}>{t('asha.dash.ashaMothers', undefined, lang)}</Text>
                  <Text style={st.kvVal}>{mothers.length}</Text>
                </View>
                <View style={[st.kv, { borderBottomWidth: 0 }]}>
                  <Text style={st.kvLabel}>{t('asha.dash.language', undefined, lang)}</Text>
                  <Pressable onPress={() => setLangModalOpen(true)} style={st.langPill}>
                    <FlaticonIcon name="globe" size={13} color={colors.white} />
                    <Text style={st.langPillText}>{LANGS[lang].native}</Text>
                  </Pressable>
                </View>
              </View>

              <Pressable
                onPress={async () => {
                  await signOut();
                  router.replace('/');
                }}
                style={({ pressed }) => [st.logoutBtn, pressed && { opacity: 0.85 }]}
              >
                <FlaticonIcon name="sign-out-alt" size={16} color={colors.navy} />
                <Text style={[st.btnText, { color: colors.navy }]}>{t('asha.dash.logout', undefined, lang)}</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      </ScrollView>

      {/* Bottom 4-tab Navigation */}
      <SafeAreaView edges={['bottom']} style={st.navSafe}>
        <View style={st.nav}>
          {(
            [
              ['today', 'home', 'asha.dash.today'],
              ['mothers', 'users', 'asha.dash.mothers'],
              ['alerts', 'bell', 'asha.dash.alerts'],
              ['profile', 'user', 'asha.dash.profile'],
            ] as [Tab, FlaticonName, 'asha.dash.today' | 'asha.dash.mothers' | 'asha.dash.alerts' | 'asha.dash.profile'][]
          ).map(([k, icon, labelKey]) => {
            const active = tab === k;
            const tint = active ? colors.navy : colors.textMuted;
            return (
              <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" style={st.navBtn}>
                <View style={st.navIconWrap}>
                  <FlaticonIcon name={icon} size={21} color={tint} />
                  {k === 'alerts' && urgentAlertCount > 0 ? (
                    <View style={st.badge}>
                      <Text style={st.badgeText}>{urgentAlertCount}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[st.navLabel, { color: tint }, active && { fontWeight: '700' }]} numberOfLines={1}>
                  {t(labelKey, undefined, lang)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </SafeAreaView>

      {/* Mother Detail Sheet */}
      <MotherDetailSheet
        mother={selectedMother}
        lang={lang}
        onClose={() => setSelectedMotherId(null)}
        onUpdated={() => void load()}
        onToast={showToast}
      />

      {/* 5-Language Picker Modal */}
      <LanguagePickerModal
        visible={langModalOpen}
        current={lang}
        onSelect={(code) => setLang(code)}
        onClose={() => setLangModalOpen(false)}
      />

      {/* Toast */}
      {toastMsg ? (
        <View style={st.toast} pointerEvents="none">
          <Text style={st.toastText}>{toastMsg}</Text>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function KpiTile({
  count,
  label,
  accent,
  onPress,
}: {
  count: number;
  label: string;
  accent: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [st.tile, { borderLeftColor: accent }, pressed && { opacity: 0.9 }]}
    >
      <Text style={[st.tileCount, { color: accent }]}>{count}</Text>
      <Text style={st.tileLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function alertDescription(a: AlertRow, lang: LangCode): string {
  if (a.type === 'sos') return t('asha.dash.sosNow', undefined, lang);
  if (a.type === 'danger_sign') {
    const sign = typeof a.payload?.sign === 'string' ? a.payload.sign : typeof a.payload?.category === 'string' ? a.payload.category : '';
    return sign ? dangerSignLabel(sign, lang) : t('asha.dash.danger', undefined, lang);
  }
  if (a.payload?.reason === 'missedCheckin' || a.type === 'missed_checkup') {
    return t('asha.dash.missedCheckin', undefined, lang);
  }
  if (a.payload?.reason === 'newMother' || a.type === 'rch_missing') {
    return t('asha.dash.newMother', undefined, lang);
  }
  if (a.payload?.reason === 'planDone') {
    return t('asha.dash.planDone', undefined, lang);
  }
  return a.type.replace(/_/g, ' ');
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  scroll: { paddingBottom: 24 },
  wrap: { padding: space.lg },
  sosCard: {
    backgroundColor: colors.redFilled,
    borderRadius: 18,
    padding: 16,
    marginBottom: space.lg,
    ...shadow.sos,
  },
  sosRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sosDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.white },
  sosTitle: { color: colors.white, fontSize: 16, fontWeight: '700', flex: 1 },
  sosSub: { color: 'rgba(255,255,255,0.9)', fontSize: 13, marginTop: 6, marginBottom: 12 },
  sosBtns: { flexDirection: 'row', gap: 10 },
  btn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  btnWhite: { backgroundColor: colors.white },
  btnOutlineWhite: { borderWidth: 2, borderColor: colors.white, backgroundColor: 'transparent' },
  btnSaffron: { backgroundColor: colors.saffron },
  btnGhost: { backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.sandDeep },
  btnText: { fontSize: 15, fontWeight: '700' },
  calmBanner: {
    backgroundColor: colors.greenLight,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  calmText: { color: colors.greenText, fontWeight: '700', fontSize: 15 },
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.md,
    marginBottom: space.xl,
  },
  tile: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: colors.white,
    borderRadius: radius.tile,
    padding: 14,
    borderLeftWidth: 5,
    ...shadow.card,
  },
  tileCount: { fontFamily: headingFont, fontSize: 28, fontWeight: '700', lineHeight: 32 },
  tileLabel: { fontSize: 14, color: colors.textMuted, marginTop: 2 },
  secTitle: { fontFamily: headingFont, fontSize: 18, fontWeight: '700', color: colors.navy, marginBottom: 10 },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  searchWrap: {
    flex: 1,
    minHeight: 48,
    backgroundColor: colors.white,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.sandDeep,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.navy, paddingVertical: 8 },
  addBtn: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.saffron,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filters: { gap: 8, paddingBottom: 12 },
  filterPill: {
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.sandDeep,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  filterPillOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  filterText: { fontSize: 14, fontWeight: '600', color: colors.navy },
  alertCard: {
    backgroundColor: colors.white,
    borderRadius: radius.tile,
    padding: 14,
    marginBottom: 10,
    borderLeftWidth: 5,
    ...shadow.card,
  },
  alertName: { fontSize: 16, fontWeight: '700', color: colors.navy },
  alertMeta: { fontSize: 13, fontWeight: '400', color: colors.textMuted },
  alertWhy: { fontSize: 14, fontWeight: '600', marginTop: 4 },
  alertBtns: { flexDirection: 'row', gap: 10, marginTop: 10 },
  alertBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  alertBtnText: { fontSize: 14, fontWeight: '700' },
  profTop: { alignItems: 'center', paddingVertical: 14 },
  profAvatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    ...shadow.card,
  },
  profAvatarText: { fontFamily: headingFont, fontSize: 28, fontWeight: '700', color: colors.navy },
  profName: { fontFamily: headingFont, fontSize: 22, fontWeight: '700', color: colors.navy },
  profSub: { fontSize: 14, color: colors.textMuted, marginTop: 2 },
  profBox: {
    backgroundColor: colors.white,
    borderRadius: radius.tile,
    padding: 16,
    marginBottom: space.md,
    ...shadow.card,
  },
  kv: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: colors.sand,
  },
  kvLabel: { fontSize: 15, color: colors.textMuted },
  kvVal: { fontSize: 15, fontWeight: '700', color: colors.navy },
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.navy,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  langPillText: { color: colors.white, fontSize: 13, fontWeight: '700' },
  logoutBtn: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.sandDeep,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyNote: { fontSize: 14, color: colors.textMuted, textAlign: 'center', paddingVertical: 24 },
  navSafe: { backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.sand },
  nav: { flexDirection: 'row', paddingTop: 6, paddingBottom: 8 },
  navBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 50, gap: 3 },
  navIconWrap: { position: 'relative' },
  navLabel: { fontSize: 12, fontWeight: '600' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -12,
    backgroundColor: colors.redFilled,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.white, fontSize: 11, fontWeight: '700' },
  toast: {
    position: 'absolute',
    bottom: 92,
    alignSelf: 'center',
    backgroundColor: colors.navy,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
  },
  toastText: { color: colors.white, fontSize: 14, fontWeight: '600' },
});
