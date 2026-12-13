import { colors, homeView, schemeText, SCHEME_BY_ID, space, todayIso } from '@janani/shared';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { a, ago, alertLabel, Chip, empty, Header, Loading, planLabel, Row, Section } from '@/asha/ui';
import { api, type AshaMother } from '@/lib/api';
import { call } from '@/lib/telephony';
import { useLang } from '@/lib/session';
import { BigButton, Field } from '@/ui/kit';

/** Mother detail for her ASHA: header, actions, "Needs from you", one-tap closers, timeline. */
export default function AshaMotherScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const lang = useLang();
  const [d, setD] = useState<AshaMother | null>(null);
  const [loading, setLoading] = useState(true);
  const [closing, setClosing] = useState(false);
  const [note, setNote] = useState('');
  const [rch, setRch] = useState('');
  const load = useCallback(async () => { try { setD(await api.ashaMother(id)); } catch (e) { Alert.alert('Could not load', String(e)); } finally { setLoading(false); } }, [id]);
  // useFocusEffect so returning from chat/closers refreshes the detail.
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const schemeName = (schemeId: string) => { const s = SCHEME_BY_ID[schemeId]; return s ? schemeText(s, 'name', lang) : schemeId; };
  const close = async (body: Record<string, unknown> & { kind: string }, done = 'Saved') => {
    if (closing) return; // guard double-taps
    setClosing(true);
    try { await api.closer(id, body); await load(); Alert.alert(done); } catch (e) { Alert.alert('Not saved', String(e)); } finally { setClosing(false); }
  };
  if (!d) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.ashaBg }} edges={['top']}>
        <Header />
        {loading ? <Loading /> : null}
      </SafeAreaView>
    );
  }
  const b = d.bundle;
  const v = homeView(b, todayIso());
  const open = b.checkups.filter((c) => !c.doneAt);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ashaBg }} edges={['top']}>
      <Header />
      <ScrollView contentContainerStyle={{ padding: space.lg }}>
        <Text style={{ fontSize: 26, fontWeight: '900', color: colors.navy }}>{b.mother.name}</Text>
        <Text style={a.sub}>
          {v.gestation ? `Month ${v.gestation.month} · week ${v.gestation.weeks}` : 'Date unknown'} {b.mother.eddVerified ? '✅ verified' : '· not verified'} · {b.mother.village ?? ''} · {b.mother.lang}
        </Text>
        <View style={[a.chips, { marginVertical: space.md }]}>
          {d.phone ? <Chip label="📞 Call" onPress={() => void call(d.phone!)} /> : null}
          <Chip label="💬 Chat" onPress={() => router.push({ pathname: '/chat', params: { motherId: id } })} />
        </View>

        <Section title="Needs from you">
          {!b.mother.eddVerified ? <Row tone="warn" title="Verify date from her card" right={<Chip label="Verified" onPress={() => void close({ kind: 'date' })} />} /> : null}
          {b.mother.rchStatus !== 'registered' ? (
            <View style={[a.row, a.warn]}>
              <Field placeholder="RCH number" value={rch} onChangeText={setRch} keyboardType="number-pad" style={{ flex: 1 }} />
              <Chip label="Add" onPress={() => rch.length >= 6 && void close({ kind: 'rch', number: rch })} />
            </View>
          ) : null}
          {b.papers.length ? <Row title={`${b.papers.length} paper photo(s)`} sub="Check reports, type Hb/BP/weight at the check-up" /> : null}
        </Section>

        <Section title="Check-ups">
          {open.length ? open.slice(0, 4).map((c) => (
            <Row key={c.id} title={`${c.kind} · ${c.dueDate}`} sub={c.dueDate < todayIso() ? 'missed' : 'upcoming'} right={<Chip label="Done" onPress={() => void close({ kind: 'checkup', checkupId: c.id }, 'Check-up done')} />} />
          )) : empty('None open.')}
        </Section>

        <Section title="Birth plan">
          {Object.entries(b.plan)
            .filter(([k]) => !['transport', 'companion', 'money', 'bloodDonor'].includes(k))
            .map(([k, p]) => <Row key={k} title={planLabel(k)} sub={`${p.status}${p.value ? ` · ${p.value}` : ''}`} />)}
        </Section>

        <Section title="Schemes">
          {v.money.length ? v.money.map((m) => (
            <Row key={m.scheme.id} title={schemeName(m.scheme.id)} sub={m.status}
              right={<View style={a.chips}><Chip label="Applied" onPress={() => void close({ kind: 'scheme', scheme: m.scheme.id, status: 'applied' })} /><Chip label="Got it" onPress={() => void close({ kind: 'scheme', scheme: m.scheme.id, status: 'received' })} /></View>} />
          )) : empty('None found yet.')}
        </Section>

        <Section title="Log visit">
          <Field placeholder="What happened (optional)" value={note} onChangeText={setNote} multiline />
          <BigButton icon="✅" label="Visit done" onPress={async () => { await close({ kind: 'visit', note: note || undefined }, 'Visit logged'); setNote(''); }} />
          {d.visits.map((x) => <Row key={x.id} title={ago(x.visited_at)} sub={x.summary?.text ?? x.note_text ?? ''} />)}
        </Section>

        <Section title="She asked Janani">
          {d.asks.length ? d.asks.map((q, i) => <Row key={i} title={q.detail.q} sub={`${q.detail.category} · ${ago(q.at)}`} />) : empty('Nothing yet.')}
        </Section>

        <Section title="Alerts">
          {d.alerts.length ? d.alerts.map((x) => (
            <Row key={x.id} title={`${alertLabel(x.type)} · ${x.severity}`} sub={`${ago(x.created_at)}${x.resolved_at ? ' · closed' : ''}`}
              right={!x.resolved_at && x.type !== 'sos' ? <Chip label="Close" onPress={() => void close({ kind: 'alert', alertId: x.id })} /> : undefined} />
          )) : empty('None.')}
        </Section>

        <Section title="Activity">
          {d.timeline.slice(0, 15).map((t, i) => <Text key={i} style={a.sub}>{ago(t.at)} · {t.kind} · {t.channel}{t.status ? ` · ${t.status}` : ''}</Text>)}
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}
