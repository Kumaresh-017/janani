import { colors, isLangCode, LANGS, parseMonths, parseName, phoneForReadback, REVIEWED_LANGS, space, t, type LangCode } from '@janani/shared';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { a, Chip, goToAshaHome } from '@/asha/ui';
import { api, ApiError } from '@/lib/api';
import { logger } from '@/lib/log';
import { useLang } from '@/lib/session';
import { BigButton, Field, MicButton, Screen } from '@/ui/kit';
import { useVoiceRecorder } from '@/voice/recorder';

/** Extract a 10-digit phone number from a transcript without merging adjacent numbers like "6 months". */
function scanPhone(t: string): string | null {
  const matches = [...t.matchAll(/(?:\+?91[\s.-]?)?(?<!\d)(\d(?:[\s.-]?\d){9})(?!\d)/g)]
    .map((m) => m[1]!.replace(/\D/g, ''))
    .filter((d) => d.length === 10);
  return matches.find((d) => /^[6-9]/.test(d)) ?? matches[0] ?? null;
}

/** Fallback local name extractor for multi-field utterances like "Saraswathi, 4 months, 1234567899". */
function scanName(t: string): string | null {
  const direct = parseName(t);
  if (direct) return direct;
  const cleaned = t
    .replace(/(?:\+?91[\s.-]?)?\d(?:[\s.-]?\d){9}/g, ' ')
    .replace(/\b\d{1,2}\s*(?:months?|mos?|weeks?|wks?)(?:\s+pregnant)?\b/giu, ' ')
    .replace(/\b(?:pregnant|phone|number|mobile|name|is|her)\b/giu, ' ');
  for (const part of cleaned.split(/[,;.\n|]+/)) {
    const n = parseName(part.replace(/\d+/g, '').trim());
    if (n) return n;
  }
  return null;
}

/** Fallback local months extractor that ignores 10-digit phone numbers in the same utterance. */
function scanMonths(t: string): number | null {
  const withoutPhone = t.replace(/(?:\+?91[\s.-]?)?\d(?:[\s.-]?\d){9}/g, ' ');
  return parseMonths(withoutPhone);
}

type Field = 'name' | 'months' | 'phone';
const LANG_CHIPS = REVIEWED_LANGS;
const MAX_MS = 28_000; // guardrail 3: hard auto-stop
const COUNT_FROM = 25; // guardrail 3: countdown shown to the ASHA

/**
 * ASHA adds a mother (docs §1 ONB-03). Primary path: "Add Mother (Voice)" — she taps the mic and
 * says e.g. "Lakshmi, 5 months pregnant, phone 9876543210"; ElevenLabs STT → /onboarding/voice-extract
 * fills ONE preview card. Five guardrails: spaced phone digits + tap-to-edit; a pre-checked
 * "save my location as her home"; a 25 s countdown with hint chips; amber highlight + a mini-mic on
 * each still-missing field (no full re-record); and a language chip wired to the lang sent to the
 * server. The classic typed form stays as a secondary fallback.
 */
export default function AddMother() {
  const uiLang = useLang();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState(''); // 10 digits
  const [village, setVillage] = useState('');
  const [months, setMonths] = useState<number | null>(null);
  const [lang, setLang] = useState<LangCode>('ta');
  const [saveHere, setSaveHere] = useState(true); // guardrail 2: pre-checked
  const [manual, setManual] = useState(false);
  const [heard, setHeard] = useState(false); // a voice turn has populated the card
  const [busy, setBusy] = useState(false);
  const [filling, setFilling] = useState<Field | null>(null); // guardrail 4: which field the mini-mic targets
  const pos = useRef<{ lat: number; lng: number } | null>(null);

  // Guardrail 2: capture the ASHA's live location up front (used only if "save here" stays ticked).
  useEffect(() => {
    void (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        const g = perm.granted ? perm : await Location.requestForegroundPermissionsAsync();
        if (!g.granted) { setSaveHere(false); return; }
        const p = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 })
          ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (p) pos.current = { lat: p.coords.latitude, lng: p.coords.longitude };
      } catch (e) { logger.warn('app', 'asha gps failed', { error: String(e) }); setSaveHere(false); }
    })();
  }, []);

  const applyTranscript = async (uri: string, only: Field | null) => {
    const stt = await api.stt(uri, 'auto', 'mother name months phone').catch(() => null);
    const t = stt?.text.trim() ?? '';
    if (!t) return;
    const ex = await api.voiceExtract(t).catch(() => ({ name: null, months: null, phone: null }));
    if (!only || only === 'name') { const n = ex.name ?? scanName(t); if (n) setName(n); }
    if (!only || only === 'months') { const m = ex.months ?? scanMonths(t); if (m) setMonths(m); }
    if (!only || only === 'phone') { const d = ex.phone ?? scanPhone(t); if (d) setPhone(d); }
    setHeard(true);
  };

  const rec = useVoiceRecorder(async (r) => {
    const only = filling;
    setFilling(null);
    if (!r) return;
    setBusy(true);
    try { await applyTranscript(r.uri, only); }
    finally { setBusy(false); }
  });

  // Guardrail 3: hard auto-stop at 28 s (the recorder also stops on silence well before this).
  useEffect(() => {
    if (rec.phase === 'listening' && rec.elapsedMs >= MAX_MS) void rec.start();
  }, [rec.phase, rec.elapsedMs, rec]);

  const countdown = rec.phase === 'listening' ? Math.max(0, COUNT_FROM - Math.floor(rec.elapsedMs / 1000)) : COUNT_FROM;
  const digits = phone.replace(/\D/g, '').slice(-10);
  const valid = name.trim().length > 0 && /^[6-9]\d{9}$/.test(digits);
  const missing: Field[] = [...(name.trim() ? [] : ['name' as const]), ...(months ? [] : ['months' as const]), ...(digits.length === 10 ? [] : ['phone' as const])];

  const save = async () => {
    setBusy(true);
    try {
      const r = await api.addMother({
        name: name.trim(), phone: `+91${digits}`, village: village.trim() || undefined, months: months ?? undefined,
        lang, lat: saveHere ? pos.current?.lat ?? null : null, lng: saveHere ? pos.current?.lng ?? null : null,
      });
      Alert.alert('Added', r.sms === 'sent' ? 'Invite SMS sent.' : `Invite SMS: ${r.sms}`);
      router.back();
    } catch (e) {
      Alert.alert('Not added', e instanceof ApiError && e.code === 'phone_taken' ? 'This number is already registered.' : String(e));
    } finally { setBusy(false); }
  };

  const startMic = (field: Field | null) => { setFilling(field); void rec.start(); };

  return (
    <Screen onBack={goToAshaHome} backLabel={t('asha.dash.back', undefined, uiLang)} footer={<BigButton label="Add and send invite" disabled={!valid} busy={busy} onPress={() => void save()} />}>
      <Text style={x.title}>Add mother</Text>

      {!manual ? (
        <View style={{ gap: space.md }}>
          {/* Guardrail 3: mic + countdown + hint chips. */}
          <View style={{ alignItems: 'center', gap: space.sm }}>
            <MicButton phase={busy ? 'thinking' : rec.phase} level={rec.level}
              onPress={() => startMic(null)} label={rec.phase === 'listening' ? `${countdown}s` : heard ? 'Say again' : 'Tap and speak'} />
            <View style={a.chips}>
              <Chip label="Name" on={!!name.trim()} />
              <Chip label="Months" on={!!months} />
              <Chip label="Phone" on={digits.length === 10} />
            </View>
          </View>

          {heard ? (
            <View style={x.card}>
              {/* Name (guardrail 4: amber + mini-mic when missing). */}
              <Line label="Name" filled={!!name.trim()} onMic={() => startMic('name')} active={filling === 'name'}>
                <Field value={name} onChangeText={setName} autoCapitalize="words" maxLength={60} placeholder="Name" testID="am-name" />
              </Line>
              {/* Months */}
              <Line label="Months pregnant" filled={!!months} onMic={() => startMic('months')} active={filling === 'months'}>
                <View style={a.chips}>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((m) => <Chip key={m} label={String(m)} on={months === m} onPress={() => setMonths(m)} />)}</View>
              </Line>
              {/* Phone (guardrail 1: large spaced digits + tap-to-edit). */}
              <Line label="Phone" filled={digits.length === 10} onMic={() => startMic('phone')} active={filling === 'phone'}>
                <Field big value={phone} onChangeText={(t) => setPhone(t.replace(/[^\d ]/g, '').slice(0, 14))} keyboardType="phone-pad"
                  placeholder="98765 43210" testID="am-phone" />
                {digits.length === 10 ? <Text style={x.spaced}>{phoneForReadback(`+91${digits}`) ?? digits}</Text> : null}
                {digits.length === 10 && !/^[6-9]/.test(digits) ? <Text style={x.hint}>Indian mobile numbers start with 6–9.</Text> : null}
              </Line>

              <Field value={village} onChangeText={setVillage} placeholder="Village (optional)" testID="am-village" />

              {/* Guardrail 2: pre-checked save-location toggle. */}
              <Chip label={`${saveHere ? '☑' : '☐'}  Save my location as her home`} on={saveHere} onPress={() => setSaveHere((v) => !v)} />

              {/* Guardrail 5: language chip wired to the lang sent to /asha/mothers. */}
              <Text style={a.h}>Her language</Text>
              <View style={a.chips}>
                {LANG_CHIPS.filter(isLangCode).map((c) => (
                  <Chip key={c} label={LANGS[c].native} on={lang === c} onPress={() => setLang(c)} />
                ))}
              </View>

              {missing.length ? <Text style={x.hint}>Tap the mic on the amber fields to fill just those.</Text> : null}
            </View>
          ) : <Text style={x.hint}>Say her name, months pregnant, and phone number.</Text>}

          <BigButton kind="quiet" label="Type instead" onPress={() => setManual(true)} />
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          <Field placeholder="Name" value={name} onChangeText={setName} />
          <Field placeholder="Phone (10 digits)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          <Field placeholder="Village" value={village} onChangeText={setVillage} />
          <Text style={a.h}>Months pregnant</Text>
          <View style={a.chips}>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((m) => <Chip key={m} label={String(m)} on={months === m} onPress={() => setMonths(m)} />)}</View>
          <Text style={a.h}>Her language</Text>
          <View style={a.chips}>{LANG_CHIPS.filter(isLangCode).map((c) => <Chip key={c} label={LANGS[c].native} on={lang === c} onPress={() => setLang(c)} />)}</View>
          <Chip label={`${saveHere ? '☑' : '☐'}  Save my location as her home`} on={saveHere} onPress={() => setSaveHere((v) => !v)} />
          <BigButton kind="quiet" label="Use voice" onPress={() => setManual(false)} />
        </View>
      )}
    </Screen>
  );
}

/** One preview-card field row; highlights amber and shows a mini-mic while it is still empty. */
function Line({ label, filled, active, onMic, children }: { label: string; filled: boolean; active: boolean; onMic: () => void; children: React.ReactNode }) {
  return (
    <View style={[x.line, !filled && x.lineMissing, active && x.lineActive]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={a.h}>{label}</Text>
        {!filled ? <Chip label="🎙 Fill" onPress={onMic} /> : null}
      </View>
      {children}
    </View>
  );
}

const x = StyleSheet.create({
  title: { fontSize: 26, fontWeight: '900', color: colors.navy, marginBottom: space.md },
  card: { gap: space.md },
  line: { gap: space.sm, padding: space.sm, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' },
  lineMissing: { backgroundColor: colors.amberLight, borderColor: colors.amberBorder },
  lineActive: { borderColor: colors.saffron },
  spaced: { fontSize: 22, letterSpacing: 3, color: colors.navy, fontWeight: '700', textAlign: 'center' },
  hint: { fontSize: 14, color: colors.textMuted },
});
