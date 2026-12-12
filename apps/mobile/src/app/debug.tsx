import { colors, runSafetySelfTest, space, typography } from '@janani/shared';
import * as Device from 'expo-device';
import { useMemo, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { env, missingEnv } from '@/lib/env';
import { clearLog, entries, exportText, subscribe } from '@/lib/log';
import { flush, pending } from '@/lib/outbox';
import { Share } from 'react-native';
import { useSession } from '@/lib/session';
import { BigButton } from '@/ui/kit';
import { router } from 'expo-router';
import { VoiceTest } from '@/voice/VoiceTest';

/**
 * Hidden debug screen (long-press the logo for 1.5 s). Shows:
 * - the safety-matcher self-test run under THIS phone's JS engine (Hermes)
 * - the voice chain (bundled clip, live speech, phone voice, tiles, mic → STT)
 * - which public settings are missing (names only)
 * - the recent in-app log
 */
export default function Debug() {
  const selfTest = useMemo(() => runSafetySelfTest(), []);
  const log = useSyncExternalStore(subscribe, entries);
  const missing = missingEnv();
  const ok = selfTest.failed.length === 0 && Object.values(selfTest.features).every(Boolean);

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Section title="Safety matcher self-test">
        <Text style={[styles.big, { color: ok ? colors.green : colors.red }]}>
          {ok ? 'PASS' : 'FAIL'} · {selfTest.passed} passed · {selfTest.failed.length} failed
        </Text>
        {Object.entries(selfTest.features).map(([k, v]) => (
          <Text key={k} style={styles.row}>{v ? '✓' : '✗'} {k}</Text>
        ))}
        {selfTest.failed.map((f) => (
          <Text key={`${f.lang}:${f.text}`} style={[styles.row, { color: colors.redText }]}>
            ✗ [{f.lang}] {f.text} (expected {f.expected ? 'danger' : 'safe'})
          </Text>
        ))}
      </Section>

      <Section title="Session">
        <SessionTools />
      </Section>

      <Section title="Voice">
        <VoiceTest />
      </Section>

      <Section title="Device and config">
        <Text style={styles.row}>Device: {Device.modelName ?? 'unknown'} · {Device.isDevice ? 'real device' : 'simulator/emulator'}</Text>
        <Text style={styles.row}>Demo mode: {env.demoMode ? 'on (emergency numbers replaced)' : 'off'}</Text>
        <Text style={styles.row}>Missing settings: {missing.length ? missing.join(', ') : 'none'}</Text>
      </Section>

      <Section title={`Log (${log.length})`}>
        {[...log].reverse().slice(0, 200).map((e, i) => (
          <Text key={`${e.at}-${i}`} style={styles.mono}>
            {e.at.slice(11, 19)} {e.level.toUpperCase()} [{e.area}] {e.msg}
          </Text>
        ))}
      </Section>
    </ScrollView>
  );
}

/** Start the first-run flow again (language, consent, login), for rehearsals. */
function SessionTools() {
  const { me, session, startOver } = useSession();
  return (
    <View style={{ gap: space.sm }}>
      <Text style={styles.mono}>{session ? `logged in · ${me?.role ?? '…'} · ${me?.phone ?? ''} · next: ${me?.onboarding?.next ?? '-'}` : 'not logged in'}</Text>
      <Text style={styles.mono}>outbox: {pending().length} waiting{pending().length ? ` (${pending().map((p) => p.kind).join(', ')})` : ''}</Text>
      <BigButton kind="secondary" label="Send outbox now" onPress={() => void flush()} />
      <BigButton kind="secondary" label="Share log" onPress={() => void Share.share({ message: exportText() })} />
      <BigButton kind="quiet" label="Clear log" onPress={clearLog} />
      <BigButton kind="secondary" label="Start over (forget language, consent, login)" onPress={async () => {
        await startOver();
        router.replace('/');
      }} />
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.h}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: space.lg, gap: space.lg, backgroundColor: colors.ashaBg },
  section: { backgroundColor: colors.white, borderRadius: 16, padding: space.lg, gap: space.xs },
  h: { ...typography.caption, color: colors.navy, marginBottom: space.xs },
  big: { ...typography.button },
  row: { ...typography.body, color: colors.text },
  mono: { fontFamily: 'monospace', fontSize: 12, color: colors.text },
});
