import { colors, SOS_ICON, space } from '@janani/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { a, ago, categoryLabel, channelLabel, Header, Loading, Row, Section } from '@/asha/ui';
import { api, type AshaSosExtra } from '@/lib/api';
import { env } from '@/lib/env';
import { call } from '@/lib/telephony';
import { BigButton, toast, Toaster } from '@/ui/kit';
import type { SosView } from '@janani/shared';

/** SOS on the ASHA phone (docs/user-flows.md §6): who, what, where, what went out, "I'm going", close. Polls every 2 s. */
export default function AshaSos() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [v, setV] = useState<(SosView & AshaSosExtra) | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { setV(await api.sos(id)); } catch { /* keep last */ } finally { setLoading(false); } }, [id]);
  useEffect(() => { void load(); const t = setInterval(load, 2000); return () => clearInterval(t); }, [load]);
  const ack = async () => {
    if (busy || !v) return;
    setBusy(true);
    try { setV({ ...v, ...(await api.sosAck(id)) }); } catch { toast('Could not mark "I\'m going". Try again.'); } finally { setBusy(false); }
  };
  const resolve = async (o: 'reached_facility' | 'resolved_at_home' | 'false_alarm') => {
    if (busy || !v) return;
    setBusy(true);
    try { setV({ ...v, ...(await api.sosResolve(id, o)) }); } catch { toast('Could not close the SOS. Try again.'); } finally { setBusy(false); }
  };
  if (!v) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.red }} edges={['top']}>
        <Header light />
        {loading ? <Loading light /> : null}
        <Toaster />
      </SafeAreaView>
    );
  }
  const where = v.at ? `${v.at.lat.toFixed(5)},${v.at.lng.toFixed(5)}` : null;
  const ambulance = env.demoMode && env.demoEmergencyNumber ? env.demoEmergencyNumber : '108';
  const closed = v.status === 'resolved';
  const light = !closed;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: closed ? colors.ashaBg : colors.red }} edges={['top']}>
      <Header light={light} />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
        <Text style={{ fontSize: 28, fontWeight: '900', color: closed ? colors.navy : colors.white }}>
          {closed ? 'Closed' : 'URGENT'} · {v.mother?.name ?? ''} · {SOS_ICON[v.category]} {categoryLabel(v.category)}
        </Text>
        <Text style={{ fontSize: 16, color: closed ? colors.textMuted : colors.white }}>{v.mother?.village ?? ''} · {ago(v.createdAt)}{where ? ` · 📍 ±${Math.round(v.at!.accuracy ?? 0)} m, ${ago(v.at!.at)}` : ' · no location yet'}</Text>
        {!v.ackedAt && !closed ? <BigButton icon="🏃‍♀️" label="I'm going" busy={busy} onPress={() => void ack()} /> : null}
        <View style={a.chips}>
          {where ? <View style={{ flex: 1 }}><BigButton kind="secondary" icon="🗺️" label="Navigate" onPress={() => void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${where}`)} /></View> : null}
          {v.mother?.phone ? <View style={{ flex: 1 }}><BigButton kind="secondary" icon="📞" label="Call her" onPress={() => void call(v.mother!.phone!)} /></View> : null}
        </View>
        <BigButton kind="secondary" icon="🚑" label={`Call 108 for her${env.demoMode ? ' (DEMO)' : ''}`} onPress={() => void call(ambulance)} />
        <Section title="What has gone out" light={light}>
          {Object.entries(v.channels).map(([key, c]) => (
            <Row key={key} title={channelLabel(key, c.to)} sub={`${c.status}${c.name ? ` · ${c.name}` : ''} · ${ago(c.at)}`} tone={c.status === 'failed' ? 'warn' : undefined} />
          ))}
        </Section>
        {v.motherId ? <BigButton kind="quiet" label="Open her details" onPress={() => router.push({ pathname: '/asha-mother', params: { id: v.motherId! } })} /> : null}
        {!closed ? (
          <Section title="Close with outcome" light={light}>
            <View style={a.chips}>
              {(['reached_facility', 'resolved_at_home', 'false_alarm'] as const).map((o) => (
                <BigButton key={o} kind="secondary" label={o.replace(/_/g, ' ')} busy={busy} onPress={() => void resolve(o)} />
              ))}
            </View>
          </Section>
        ) : null}
      </ScrollView>
      <Toaster />
    </SafeAreaView>
  );
}
