import { colors, extractOnboardingDetails, LANGS, parseYesNo, radius, scriptFontStyle, space, typography, type LangCode } from '@janani/shared';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '@/lib/api';
import { logger } from '@/lib/log';
import { BigButton, Field, lineText, MicButton, Prompt, s, Screen, Tile, Tiles } from '@/ui/kit';
import { say, sayOptions, speakText, stopSpeaking } from '@/voice/player';
import { useVoiceRecorder } from '@/voice/recorder';
import type { StepProps } from './steps';

type Extracted = { name: string | null; months: number | null };
type NearAsha = { id: string; name: string; photoUrl: string | null; village: string | null; distanceKm: number | null };
type NearPlace = { village: string; district: string | null; state: string; lat: number; lng: number };
type Gps = { place: NearPlace | null; ashas: NearAsha[] };

/** Best-effort village + nearby ASHAs from GPS (falls back to all ASHAs if GPS is unavailable). */
function useGpsContext(): Gps {
  const [gps, setGps] = useState<Gps>({ place: null, ashas: [] });
  useEffect(() => {
    void (async () => {
      let here: { lat: number; lng: number } | undefined;
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        const granted = perm.granted ? perm : await Location.requestForegroundPermissionsAsync();
        if (granted.granted) {
          const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 });
          const pos = last ?? await Promise.race([
            Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
            new Promise<null>((r) => setTimeout(() => r(null), 6000)),
          ]);
          if (pos) here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        }
      } catch (e) {
        logger.warn('app', 'gps fix failed', { error: String(e) });
      }
      try {
        const [placeRes, near] = await Promise.all([
          here ? api.placeNear(here).catch(() => null) : Promise.resolve(null),
          api.ashasNear(here).catch(() => ({ ashas: [] as NearAsha[] })),
        ]);
        const p = placeRes?.place;
        setGps({
          place: p && here ? { village: p.village, district: p.district, state: p.state, lat: here.lat, lng: here.lng } : null,
          ashas: near.ashas.slice(0, 4),
        });
      } catch (e) {
        logger.warn('app', 'gps context failed', { error: String(e) });
      }
    })();
  }, []);
  return gps;
}

const MONTHS = Array.from({ length: 9 }, (_, i) => i + 1);

/**
 * Screen 3 of the self sign-up (docs §1): ONE voice turn. She says her name and how many months;
 * ElevenLabs STT → /onboarding/voice-extract → a single confirm card. "Looks right" saves name then
 * months (the server then marks her onboarded and Home opens). Re-record, or tap-tiles / type as a
 * fallback for whatever the voice turn missed. Nothing here traps her in typing.
 */
export function VoiceSignup(p: StepProps) {
  const { lang } = p;
  const gps = useGpsContext();
  const [stage, setStage] = useState<'ask' | 'thinking' | 'confirm'>('ask');
  const [ex, setEx] = useState<Extracted>({ name: null, months: null });
  const [typedName, setTypedName] = useState('');
  const [selectedAsha, setSelectedAsha] = useState<string | null>(null);
  const [activeAsha, setActiveAsha] = useState(-1);
  const [saving, setSaving] = useState(false);
  const [confirmThinking, setConfirmThinking] = useState(false);
  const touched = useRef(false);

  // Pre-select the closest ASHA automatically as soon as nearby ASHAs load.
  useEffect(() => {
    if (!selectedAsha && gps.ashas.length) setSelectedAsha(gps.ashas[0]!.id);
  }, [gps.ashas, selectedAsha]);

  const rec = useVoiceRecorder(async (r) => {
    if (!r) { setStage('ask'); void say('onb.voice.reask', lang); return; }
    setStage('thinking');
    try {
      const stt = await api.stt(r.uri, LANGS[lang].voice === 'cloud' ? lang : 'auto', 'name and months pregnant');
      const transcript = stt.text.trim();
      // Server extraction; fall back to local multi-field extractor so full sentences never become the name.
      const fromServer = transcript ? await api.voiceExtract(transcript).catch(() => ({ name: null, months: null })) : { name: null, months: null };
      const local = transcript ? extractOnboardingDetails(transcript) : { name: null, months: null };
      const name = fromServer.name ?? local.name;
      const months = fromServer.months ?? local.months;
      setEx({ name, months });
      setTypedName(name ?? '');
      setStage('confirm');
    } catch (e) {
      logger.warn('voice', 'voice sign-up failed', { code: e instanceof ApiError ? e.code : String(e) });
      setEx({ name: null, months: null });
      setStage('confirm');
      void say('common.tapPicture', lang);
    }
  });
  const recRef = useRef(rec);
  recRef.current = rec;

  // Voice-first: speak the question on `ask`, then automatically start listening (no tap required).
  useEffect(() => {
    if (stage !== 'ask') return;
    touched.current = false;
    let alive = true;
    void say('onb.voice.ask', lang).then(() => {
      if (alive && !touched.current) void recRef.current.start();
    });
    return () => { alive = false; stopSpeaking(); };
  }, [stage, lang]);

  async function save(ashaOverride?: string | null) {
    const name = (ex.name ?? typedName).trim();
    if (!name || !ex.months || saving) return;
    setSaving(true);
    stopSpeaking();
    setActiveAsha(-1);
    const ashaId = ashaOverride !== undefined ? ashaOverride : selectedAsha;
    try {
      if (gps.place) {
        await p.submit({
          step: 'place',
          village: gps.place.village,
          district: gps.place.district ?? undefined,
          state: gps.place.state,
          lat: gps.place.lat,
          lng: gps.place.lng,
        }).catch(() => {});
      }
      if (ashaId) {
        await p.submit({ step: 'asha', ashaId }).catch(() => {});
      }
      await p.submit({ step: 'name', name });
      await p.submit({ step: 'months', months: ex.months });
      // The server now reports next: 'done'; onboarding.tsx says the closing line and opens Home.
    } finally {
      setSaving(false);
    }
  }
  const saveRef = useRef(save);
  saveRef.current = save;

  function reRecord() {
    touched.current = true;
    stopSpeaking();
    setActiveAsha(-1);
    setEx({ name: null, months: null });
    setStage('ask');
  }

  // Confirm stage voice listener: she can say "yes" (saves immediately), an ASHA's name (selects & saves), or "no" (re-records).
  const confirmRec = useVoiceRecorder(async (r) => {
    if (!r) return;
    setConfirmThinking(true);
    try {
      const stt = await api.stt(r.uri, LANGS[lang].voice === 'cloud' ? lang : 'auto', 'confirm details or asha name');
      const t = stt.text.trim();
      if (!t) return;
      const matchedAsha = gps.ashas.find((a) => t.toLowerCase().includes(a.name.toLowerCase()));
      if (matchedAsha) {
        setSelectedAsha(matchedAsha.id);
        await saveRef.current(matchedAsha.id);
        return;
      }
      const yn = parseYesNo(t);
      if (yn === 'yes') { await saveRef.current(); return; }
      if (yn === 'no') { reRecord(); return; }
    } catch {
      /* user can still tap or speak again */
    } finally {
      setConfirmThinking(false);
    }
  });
  const confirmRecRef = useRef(confirmRec);
  confirmRecRef.current = confirmRec;

  // On confirm: read back her name/months, explain who the ASHA is, speak & highlight each ASHA name, then auto-listen.
  const ashaKey = gps.ashas.map((a) => a.id).join(',');
  useEffect(() => {
    if (stage !== 'confirm') return;
    touched.current = false;
    let alive = true;
    const summary = [ex.name, ex.months ? lineText(`onb.month.${ex.months}`, lang) : null].filter(Boolean).join(', ');
    void (async () => {
      if (summary) await speakText(summary, lang);
      if (!alive || touched.current) return;
      if (gps.ashas.length > 0) {
        await sayOptions(
          [{ id: 'onb.confirm.ashaExplain' }],
          gps.ashas.map((a) => ({ text: a.name })),
          lang,
          (i) => { if (alive) setActiveAsha(i); },
        );
        if (!alive || touched.current) return;
      }
      await say('onb.confirm.ask', lang);
      if (alive && !touched.current && ex.name && ex.months) {
        void confirmRecRef.current.start();
      }
    })();
    return () => { alive = false; stopSpeaking(); setActiveAsha(-1); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, ashaKey, lang]);

  if (stage === 'confirm') {
    const name = (ex.name ?? typedName).trim();
    const ready = !!name && !!ex.months;
    return (
      <Screen progress={p.progress} footer={<>
        {ready ? (
          <MicButton phase={confirmThinking ? 'thinking' : confirmRec.phase} level={confirmRec.level}
            onPress={() => { touched.current = true; stopSpeaking(); setActiveAsha(-1); void confirmRec.start(); }}
            label={confirmRec.phase === 'listening' ? lineText('ui.listening', lang) : confirmThinking ? lineText('ui.oneMoment', lang) : ''} />
        ) : null}
        <BigButton label={lineText('ui.looksRight', lang)} icon="✅" disabled={!ready} busy={saving} onPress={() => { touched.current = true; void save(); }} />
        <BigButton kind="quiet" label={lineText('ui.sayAgain', lang)} icon="🎙️" onPress={reRecord} />
      </>}>
        <Prompt text={lineText('onb.confirm.ask', lang)} mood={confirmRec.phase === 'listening' ? 'listening' : 'supportive'} onReplay={() => void say('onb.confirm.ask', lang)} />
        <View style={v.card}>
          {/* Name: show what we heard, else let her type it (never a dead end). */}
          <Text style={[v.label, scriptFontStyle(lang)]}>{lineText('onb.confirm.name', lang)}</Text>
          {ex.name
            ? <Text style={[v.value, scriptFontStyle(lang, { heading: true })]}>{ex.name}</Text>
            : <Field value={typedName} onChangeText={setTypedName} autoCapitalize="words" maxLength={60} placeholder="👤" testID="voice-name" />}

          {/* Months: show the heard month, else month tiles. */}
          <Text style={[v.label, scriptFontStyle(lang), { marginTop: space.md }]}>{lineText('onb.confirm.months', lang)}</Text>
          {ex.months
            ? <Text style={[v.value, scriptFontStyle(lang, { heading: true })]}>{lineText(`onb.month.${ex.months}`, lang)}</Text>
            : (
              <Tiles columns={3}>
                {MONTHS.map((m) => (
                  <Tile key={m} testID={`voice-month-${m}`} label={String(m)} selected={ex.months === m}
                    onPress={() => setEx((cur) => ({ ...cur, months: m }))} />
                ))}
              </Tiles>
            )}

          {gps.place?.village ? <Row k={lineText('onb.confirm.village', lang)} val={gps.place.village} lang={lang} /> : null}

          {gps.ashas.length ? (
            <View style={v.ashaSection}>
              <Text style={[v.label, scriptFontStyle(lang)]}>{lineText('onb.confirm.asha', lang)}</Text>
              <Text style={[v.ashaExplain, scriptFontStyle(lang)]}>{lineText('onb.confirm.ashaExplain', lang)}</Text>
              <View style={v.ashaList}>
                {gps.ashas.map((a, i) => {
                  const chosen = selectedAsha === a.id;
                  const speakingNow = activeAsha === i;
                  const meta = [a.village, a.distanceKm != null ? `${a.distanceKm.toFixed(1)} km` : null].filter(Boolean).join(' · ');
                  return (
                    <Pressable
                      key={a.id}
                      onPress={() => { touched.current = true; setActiveAsha(-1); setSelectedAsha(a.id); void speakText(a.name, lang); }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: chosen }}
                      style={[v.ashaCard, chosen && v.ashaCardOn, speakingNow && v.ashaCardActive]}
                    >
                      <View style={v.ashaBadge}>
                        <Text style={v.ashaInitial}>{a.name.slice(0, 1).toUpperCase()}</Text>
                      </View>
                      <View style={v.ashaBody}>
                        <Text style={[v.ashaName, scriptFontStyle(lang)]}>{a.name}</Text>
                        {meta ? <Text style={[v.ashaMeta, scriptFontStyle(lang)]}>{meta}</Text> : null}
                      </View>
                      <Text style={v.ashaCheck}>{chosen ? '✅' : '○'}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>
      </Screen>
    );
  }

  return (
    <Screen progress={p.progress} footer={
      <MicButton phase={stage === 'thinking' ? 'thinking' : rec.phase} level={rec.level}
        onPress={() => void rec.start()} label={rec.phase === 'listening' ? lineText('ui.listening', lang) : stage === 'thinking' ? lineText('ui.oneMoment', lang) : ''} />
    }>
      <Prompt text={lineText('onb.voice.ask', lang)}
        mood={stage === 'thinking' ? 'thinking' : rec.phase === 'listening' ? 'listening' : 'speaking'}
        onReplay={() => void say('onb.voice.ask', lang)} />
      {rec.phase === 'denied' ? <Text style={s.heard}>{lineText('common.tapPicture', lang)}</Text> : null}
    </Screen>
  );
}

function Row({ k, val, lang }: { k: string; val: string; lang: LangCode }) {
  return (
    <View style={v.row}>
      <Text style={[v.rowK, scriptFontStyle(lang)]}>{k}</Text>
      <Text style={[v.rowV, scriptFontStyle(lang)]}>{val}</Text>
    </View>
  );
}

const v = StyleSheet.create({
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: space.lg, gap: space.xs },
  label: { ...typography.meta, lineHeight: 21, color: colors.textMuted, fontWeight: '700' },
  value: { ...typography.h2, lineHeight: 36, color: colors.navy },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.sand },
  rowK: { ...typography.body, lineHeight: 24, color: colors.textMuted },
  rowV: { ...typography.body, lineHeight: 24, color: colors.navy, fontWeight: '700' },
  ashaSection: { marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.sand, gap: space.xs },
  ashaExplain: { ...typography.meta, color: colors.textMuted },
  ashaList: { gap: space.sm, marginTop: space.xs },
  ashaCard: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56,
    padding: space.md, borderRadius: radius.tile, backgroundColor: colors.cream,
    borderWidth: 2, borderColor: colors.sand,
  },
  ashaCardOn: { backgroundColor: colors.greenLight, borderColor: colors.greenRing },
  ashaCardActive: { backgroundColor: colors.amberLight, borderColor: colors.saffron, borderWidth: 3 },
  ashaBadge: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.navy,
    alignItems: 'center', justifyContent: 'center',
  },
  ashaInitial: { ...typography.button, color: colors.white },
  ashaBody: { flex: 1 },
  ashaName: { ...typography.body, color: colors.navy, fontWeight: '700' },
  ashaMeta: { ...typography.meta, color: colors.textMuted },
  ashaCheck: { fontSize: 20, color: colors.textMuted },
});
