import { colors, radius, space } from '@janani/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { a, ago, alertLabel, categoryLabel, Chip, empty, Loading, reason, Row, Section } from '@/asha/ui';
import { api, type AshaToday } from '@/lib/api';
import { logger } from '@/lib/log';
import { listenForTaps, registerPush } from '@/lib/push';
import { useSession } from '@/lib/session';
import { BigButton, Field } from '@/ui/kit';
import { call } from '@/lib/telephony';

/** ASHA Today (docs/user-flows.md §6): emergencies, visits, paperwork, chats. Polls every 2 s (Realtime stand-in). */
export default function AshaTodayScreen() {
  const { signOut } = useSession();
  const [d, setD] = useState<AshaToday | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const load = useCallback(async () => {
    try { setD(await api.ashaToday()); } catch (e) { logger.warn('net', 'asha today failed', { error: String(e) }); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void registerPush(); return listenForTaps(); }, []);
  useFocusEffect(useCallback(() => {
    void load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [load]));
  const open = (id: string) => router.push({ pathname: '/asha-mother', params: { id } });
  const chat = (motherId: string) => router.push({ pathname: '/chat', params: { motherId } });

  if (loading && !d) {
    return <SafeAreaView style={{ flex: 1, backgroundColor: colors.ashaBg }} edges={['top']}><Loading /></SafeAreaView>;
  }

  const mothers = (d?.mothers ?? []).filter((m) => !query.trim() || (m.name ?? '').toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ashaBg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: space.lg }} refreshControl={<RefreshControl refreshing={busy} onRefresh={async () => { setBusy(true); await load(); setBusy(false); }} />}>
        <Text style={{ fontSize: 26, fontWeight: '900', color: colors.navy, marginBottom: space.md }}>Today{d ? ` · ${d.asha.name}` : ''}</Text>
        <View style={k.strip}>
          <Kpi label="Emergencies" value={d?.emergencies.length ?? 0} tone={d?.emergencies.length ? 'red' : undefined} />
          <Kpi label="Visits" value={d?.visits.length ?? 0} />
          <Kpi label="Unread" value={d?.unreadChats.length ?? 0} />
        </View>
        <Section title="🚨 Emergencies now" count={d?.emergencies.length}>
          {d?.emergencies.length ? d.emergencies.map((e) => (
            <Row key={e.id} tone={e.ack_at ? 'warn' : 'urgent'} title={`${alertLabel(e.type)} · ${e.name ?? ''}`}
              sub={`${e.payload?.category ? categoryLabel(String(e.payload.category)) : ''} · ${ago(e.created_at)}${e.ack_at ? ' · acknowledged' : ''}`}
              onPress={() => (e.type === 'sos' && e.payload?.sosId ? router.push({ pathname: '/asha-sos', params: { id: String(e.payload.sosId) } }) : open(e.mother_id))} />
          )) : empty('None. 🙏')}
        </Section>
        <Section title="🏠 Visit today" count={d?.visits.length}>
          {d?.visits.length ? d.visits.map((v) => <Row key={v.motherId} title={`${v.name ?? '—'} · ${v.village ?? ''}`} sub={v.reasons.map(reason).join(' · ')} onPress={() => open(v.motherId)} />) : empty('Nothing due.')}
        </Section>
        <Section title="📄 Paperwork" count={(d?.paperwork.rchMissing.length ?? 0) + (d?.paperwork.schemesPending.length ?? 0)}>
          {d?.paperwork.rchMissing.map((m) => (
            <Row key={`rch-${m.motherId}`} tone="warn" title={m.name ?? '—'} sub="Missing RCH number" onPress={() => open(m.motherId)} />
          ))}
          {d?.paperwork.schemesPending.map((s, i) => (
            <Row key={`sch-${s.motherId}-${i}`} tone="warn" title={s.name ?? '—'} sub={`Scheme to apply · ${s.scheme}`} onPress={() => open(s.motherId)} />
          ))}
          {d && !d.paperwork.rchMissing.length && !d.paperwork.schemesPending.length ? empty('All done.') : null}
        </Section>
        <Section title="💬 Unread chats" count={d?.unreadChats.length}>
          {d?.unreadChats.length ? d.unreadChats.map((c) => (
            <Row key={c.motherId}
              title={`${c.name ?? '—'}${c.unread ? `  ·  ${c.unread} new` : ''}`}
              sub={c.lastText ?? undefined}
              onPress={() => chat(c.motherId)} />
          )) : empty('No new messages.')}
        </Section>
        {d?.otherAlerts.length ? (
          <Section title="🔔 Other alerts" count={d.otherAlerts.length}>
            {d.otherAlerts.map((x) => <Row key={x.id} title={`${x.name ?? ''} · ${alertLabel(x.type)}`} sub={ago(x.created_at)} onPress={() => open(x.mother_id)} />)}
          </Section>
        ) : null}
        <Section title="👩 My mothers" count={d?.mothers.length}>
          <Field placeholder="Search by name" value={query} onChangeText={setQuery} style={{ marginBottom: space.sm }} />
          {mothers.length ? mothers.map((m) => (
            <Row key={m.id} title={m.name ?? '—'} sub={`${m.village ?? ''}${m.month ? ` · month ${m.month}` : ''} · ${m.status}`} onPress={() => open(m.id)}
              right={<View style={a.chips}>
                {m.phone ? <Chip label="📞 Call" onPress={() => void call(m.phone!)} /> : null}
                <Chip label="💬 Chat" onPress={() => chat(m.id)} />
              </View>} />
          )) : empty(query.trim() ? 'No match.' : 'No mothers yet.')}
        </Section>
        <View style={a.chips}>
          <View style={{ flex: 1 }}><BigButton icon="➕" label="Add mother" onPress={() => router.push('/asha-add')} /></View>
        </View>
        <BigButton kind="quiet" label="Sign out" onPress={async () => { await signOut(); router.replace('/'); }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Kpi({ label, value, tone }: { label: string; value: number; tone?: 'red' }) {
  return (
    <View style={[k.kpi, tone === 'red' && value > 0 && { backgroundColor: colors.redFilled }]}>
      <Text style={[k.value, tone === 'red' && value > 0 && { color: colors.white }]}>{value}</Text>
      <Text style={[k.label, tone === 'red' && value > 0 && { color: colors.white }]}>{label}</Text>
    </View>
  );
}

const k = StyleSheet.create({
  strip: { flexDirection: 'row', gap: space.sm, marginBottom: space.lg },
  kpi: { flex: 1, backgroundColor: colors.white, borderRadius: radius.tile, paddingVertical: space.md, alignItems: 'center' },
  value: { fontSize: 24, fontWeight: '900', color: colors.navy },
  label: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
});
