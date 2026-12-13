import {
  approxMonthFromLmpMonth, checkSafety, colors, getOnboardingStep, isDontKnow, isNoOwnPhone, LANGS,
  matchLanguage, normalizePhone, ONBOARDING_FLOW, parseConsentReply, parseMonths, parseName, parseYesNo,
  radius, resolveOnboardingLine, scriptFontStyle, space, spokenToDigits, todayIso, typography,
  type LangCode, type OnboardingStepSpec, type VoiceCheckResult,
} from '@janani/shared';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '@/lib/api';
import { CONSENT_VERSION } from '@/lib/consent';
import { logger } from '@/lib/log';
import { prefs } from '@/lib/prefs';
import { useLang, useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { BigButton, Centered, Field, lineText, MicButton, Prompt, s, Screen, Tile, Tiles } from '@/ui/kit';
import { speakText, stopSpeaking } from '@/voice/player';
import { useLiveSpeech } from '@/voice/useLiveSpeech';
import { detectPhoneNumber } from '../../modules/phone-hint';

type StepId = 'language' | 'intro_consent' | 'name' | 'phone' | 'months' | 'lmp_month' | 'login_success' | 'asha_intro';

type PendingConfirm = {
  value: string | number;
  displayText: string;
  readbackText: string;
  onAccept: () => Promise<void>;
  onRejectSayIds?: string[];
};

const { infoScreenAutoAdvanceMs, maxReasks, confirm: confirmDefaults } = ONBOARDING_FLOW.defaults;

function textFor(id: string, lang: LangCode, params?: Record<string, string | number>): string {
  return resolveOnboardingLine(id, lang, params)?.text ?? lineText(id, lang, params);
}

async function speakLine(id: string, lang: LangCode, params?: Record<string, string | number>): Promise<void> {
  const r = resolveOnboardingLine(id, lang, params);
  if (r) await speakText(r.text, r.lang);
}

const formatPhoneInput = (raw: string): string => {
  const d = spokenToDigits(raw);
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d.slice(0, 10);
};

/**
 * Single JSON-driven onboarding runner powered by content/onboarding-flow.json.
 * Handles: language -> intro_consent -> name -> phone -> months (or lmp_month) -> login_success -> asha_intro.
 */
export function JsonOnboarding({ initialStep }: { initialStep: StepId }) {
  const lang = useLang();
  const { setLang, setMe, refresh } = useSession();
  const [stepId, setStepId] = useState<StepId>(initialStep);
  const [waiting, setWaiting] = useState(false);
  const [activeTile, setActiveTile] = useState(-1);
  const [fieldText, setFieldText] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const reasksRef = useRef(0);
  const [paused, setPaused] = useState(false);
  const [confirming, setConfirming] = useState<PendingConfirm | null>(null);
  const [voiceCheckLang, setVoiceCheckLang] = useState<LangCode | null>(null);
  const [langTapEnabled, setLangTapEnabled] = useState(false);
  const [langResetNonce, setLangResetNonce] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [ashaName, setAshaName] = useState('Selvi');

  const touched = useRef(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const infoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const step: OnboardingStepSpec = getOnboardingStep(stepId) ?? ONBOARDING_FLOW.steps[0]!;
  const activeLang: LangCode = voiceCheckLang ?? lang;

  const clearTimers = useCallback(() => {
    if (confirmTimer.current) { clearTimeout(confirmTimer.current); confirmTimer.current = null; }
    if (infoTimer.current) { clearTimeout(infoTimer.current); infoTimer.current = null; }
  }, []);

  const goStep = useCallback((next: StepId) => {
    clearTimers();
    stopSpeaking();
    recRef.current?.cancel();
    touched.current = false;
    setActiveTile(-1);
    setFieldText('');
    reasksRef.current = 0;
    setPaused(false);
    setConfirming(null);
    setVoiceCheckLang(null);
    setLangTapEnabled(false);
    setError(null);
    setWaiting(false);
    setStepId(next);
  }, [clearTimers]);

  // ── Real-time on-device speech recognition (streams live transcript into Field, works pre-login) ──
  const speechLocale = voiceCheckLang
    ? LANGS[voiceCheckLang].deviceTts
    : (stepId === 'language' ? 'en-IN' : LANGS[lang].deviceTts);
  const analyzeVoice = stepId === 'language' && !voiceCheckLang && Boolean(step.voiceCheck?.enabled);
  const rec = useLiveSpeech({
    locale: speechLocale,
    analyzeVoice,
    onPartial: (partial) => {
      if (confirming) return;
      setFieldText(stepId === 'phone' ? formatPhoneInput(partial) : partial);
    },
    onFinal: async (raw, voiceCheck) => {
      if (raw && checkSafety(raw, activeLang)) {
        stopSpeaking();
        router.push('/sos');
        return;
      }

      if (voiceCheckLang) {
        if (!raw) {
          if (reasksRef.current < maxReasks) {
            reasksRef.current += 1;
            const askId = step.voiceCheck?.askLineId ?? 'onb.voiceCheck.ask';
            setSpeaking(true);
            await speakLine(askId, voiceCheckLang);
            setSpeaking(false);
            if (!touched.current) void recRef.current.start();
          } else {
            setPaused(true);
          }
          return;
        }
        setFieldText(raw);
        const yn = parseYesNo(raw);
        if (yn === 'yes') await handleVoiceCheckChoice('yes');
        else if (yn === 'no') await handleVoiceCheckChoice('no');
        else {
          setSpeaking(true);
          await speakLine('common.notHeard', voiceCheckLang);
          setSpeaking(false);
          if (!touched.current) void recRef.current.start();
        }
        return;
      }

      if (confirming) {
        if (!raw) return; // 3s timer handles silence -> accept
        const yn = parseYesNo(raw);
        clearTimers();
        const cur = confirming;
        setConfirming(null);
        if (yn === 'no') {
          setFieldText('');
          if (cur.onRejectSayIds?.length) {
            setSpeaking(true);
            for (const id of cur.onRejectSayIds) await speakLine(id, lang);
            setSpeaking(false);
          }
          if (!touched.current) void recRef.current.start();
        } else {
          await cur.onAccept();
        }
        return;
      }

      const triggerReask = async () => {
        // Rule 6: no answer in 10s -> re-ask once and wait another 10s; then pause for tap/type fallback.
        if (stepId === 'language') setLangTapEnabled(true);
        if (reasksRef.current < maxReasks) {
          reasksRef.current += 1;
          const reaskId = step.prompt.reaskLineId ?? step.prompt.lineIds.at(-1)!;
          setSpeaking(true);
          await speakLine(reaskId, lang);
          setSpeaking(false);
          if (!touched.current) void recRef.current.start();
        } else {
          setPaused(true);
        }
      };

      if (!raw) {
        await triggerReask();
        return;
      }

      setFieldText(stepId === 'phone' ? formatPhoneInput(raw) : raw);
      await handleVoiceText(raw, voiceCheck);
    },
  });
  const recRef = useRef(rec);
  recRef.current = rec;

  // ── Start 3-second positive confirmation ("Did I say it right?" / "Is that right?") ──
  const startConfirm = useCallback(async (c: PendingConfirm) => {
    clearTimers();
    setConfirming(c);
    setSpeaking(true);
    await speakText(c.readbackText, lang);
    setSpeaking(false);
    const listenMs = step.confirmations[0]?.listenMs ?? confirmDefaults.listenMs;
    void recRef.current.start();
    confirmTimer.current = setTimeout(() => {
      confirmTimer.current = null;
      setConfirming(null);
      void c.onAccept();
    }, listenMs);
  }, [clearTimers, lang, step.confirmations]);

  // ── Step-specific commit actions ──
  const commitLanguage = useCallback(async (code: LangCode) => {
    stopSpeaking();
    setActiveTile(-1);
    setLang(code);
    await speakLine('lang.chosen', code);
    goStep('intro_consent');
  }, [goStep, setLang]);

  const handleVoiceCheckChoice = useCallback(async (choice: 'yes' | 'no') => {
    const targetLang = voiceCheckLang;
    if (!targetLang) return;
    touched.current = true;
    stopSpeaking();
    recRef.current?.cancel();
    setActiveTile(-1);
    if (choice === 'yes') {
      setVoiceCheckLang(null);
      await commitLanguage(targetLang);
      return;
    }
    const rejectId = step.voiceCheck?.rejectLineId ?? 'onb.voiceCheck.mothersOnly';
    setSpeaking(true);
    await speakLine(rejectId, targetLang);
    setSpeaking(false);
    touched.current = false;
    setVoiceCheckLang(null);
    setLangTapEnabled(false);
    setFieldText('');
    reasksRef.current = 0;
    setPaused(false);
    setLangResetNonce((n) => n + 1);
  }, [commitLanguage, step.voiceCheck?.rejectLineId, voiceCheckLang]);

  const commitConsent = useCallback(async (choice: 'yes' | 'later' | 'why') => {
    stopSpeaking();
    setActiveTile(-1);
    if (choice === 'yes') {
      prefs.setConsent({ version: CONSENT_VERSION, at: new Date().toISOString(), under18: false });
      goStep('name');
    } else if (choice === 'later') {
      setSpeaking(true);
      await speakLine('onb.consent.later', lang);
      setSpeaking(false);
      setWaiting(true);
    } else {
      setSpeaking(true);
      await speakLine('onb.consent.why', lang);
      setSpeaking(false);
      if (!touched.current) void recRef.current.start();
    }
  }, [goStep, lang]);

  const commitName = useCallback(async (name: string) => {
    prefs.setPendingName(name);
    goStep('phone');
  }, [goStep]);

  const commitPhone = useCallback(async (rawDigits: string) => {
    const digits = normalizePhone(rawDigits);
    if (!digits) { setError(lineText('onb.err.phone', lang)); return; }
    if (!supabase) { setError(lineText('common.tryAgain', lang)); return; }
    setError(null);
    try {
      const { access_token, refresh_token } = await api.directLogin(`+91${digits}`);
      const { error: authErr } = await supabase.auth.setSession({ access_token, refresh_token });
      if (authErr) throw authErr;
      prefs.setPhone(null);
      const m = await refresh();
      if (m?.role === 'asha') { router.replace('/asha'); return; }
      if (m?.mother?.onboarded) { router.replace('/home'); return; }
      goStep('months');
    } catch (e) {
      logger.warn('app', 'direct login failed', { error: String(e) });
      setError(lineText('common.tryAgain', lang));
      void speakLine('common.tryAgain', lang);
    }
  }, [goStep, lang, refresh]);

  const commitMonths = useCallback(async (months: number | 'unknown') => {
    setError(null);
    try {
      const near = await api.ashasNear().catch(() => ({ ashas: [] }));
      const asha = near.ashas[0];
      if (asha) {
        setAshaName(asha.name);
        await api.onboarding({ answer: { step: 'asha', ashaId: asha.id } }).catch(() => {});
      }
      const updated = await api.onboarding({ answer: { step: 'months', months } });
      setMe(updated);
      goStep('login_success');
    } catch (e) {
      logger.warn('app', 'save months failed', { error: String(e) });
      setError(lineText('common.tryAgain', lang));
    }
  }, [goStep, lang, setMe]);

  // ── Handle voice transcript per step ──
  const handleVoiceText = async (raw: string, voiceCheck: VoiceCheckResult) => {
    if (stepId === 'language') {
      const code = matchLanguage(raw);
      if (code) {
        if (step.voiceCheck?.enabled && voiceCheck.soundsMasculine) {
          reasksRef.current = 0;
          setPaused(false);
          setFieldText('');
          setVoiceCheckLang(code);
        } else {
          await commitLanguage(code);
        }
      } else {
        setLangTapEnabled(true);
        await speakLine('common.notHeard', lang);
        void recRef.current.start();
      }
      return;
    }
    if (stepId === 'intro_consent') {
      const reply = parseConsentReply(raw);
      if (reply) await commitConsent(reply);
      else { await speakLine('common.notHeard', lang); void recRef.current.start(); }
      return;
    }
    if (stepId === 'name') {
      const parsed = parseName(raw);
      if (!parsed) {
        await speakLine('onb.name.reask', lang);
        void recRef.current.start();
        return;
      }
      setFieldText(parsed);
      await startConfirm({
        value: parsed,
        displayText: parsed,
        readbackText: textFor('onb.name.readback', lang, { name: parsed }),
        onAccept: () => commitName(parsed),
        onRejectSayIds: ['onb.name.reask'],
      });
      return;
    }
    if (stepId === 'phone') {
      if (isNoOwnPhone(raw)) {
        await speakLine('onb.phone.noOwnPhone', lang);
        void recRef.current.start();
        return;
      }
      const digits = normalizePhone(spokenToDigits(raw));
      if (!digits) {
        await speakLine('onb.phone.short', lang);
        void recRef.current.start();
        return;
      }
      setFieldText(digits);
      const formattedPhone = `${digits.slice(0, 5)} ${digits.slice(5)}`;
      await startConfirm({
        value: digits,
        displayText: `+91 ${formattedPhone}`,
        readbackText: textFor('onb.phone.readback', lang, { phone: formattedPhone }),
        onAccept: () => commitPhone(digits),
      });
      return;
    }
    if (stepId === 'months') {
      if (isDontKnow(raw)) {
        goStep('lmp_month');
        return;
      }
      const m = parseMonths(raw);
      if (!m || m < 1 || m > 9) {
        await speakLine('common.notHeard', lang);
        void recRef.current.start();
        return;
      }
      setFieldText(String(m));
      await startConfirm({
        value: m,
        displayText: lineText(`onb.month.${m}`, lang),
        readbackText: textFor('onb.months.readback', lang, { month: m }),
        onAccept: () => commitMonths(m),
      });
      return;
    }
    if (stepId === 'lmp_month') {
      if (isDontKnow(raw)) {
        await speakLine('common.ashaWillHelp', lang);
        await commitMonths(5);
        return;
      }
      const lower = raw.toLowerCase();
      const idx = step.input.tiles.findIndex((t) => {
        if (!t.labelLineId || t.key === 'unknown') return false;
        return lower.includes(lineText(t.labelLineId, lang).toLowerCase()) || lower.includes(lineText(t.labelLineId, 'en').toLowerCase());
      });
      if (idx >= 0) {
        const calMonth = Number(step.input.tiles[idx]!.key);
        const approx = approxMonthFromLmpMonth(calMonth, todayIso());
        await startConfirm({
          value: approx,
          displayText: lineText(`onb.month.${approx}`, lang),
          readbackText: textFor('onb.months.readback', lang, { month: approx }),
          onAccept: () => commitMonths(approx),
        });
      } else {
        await speakLine('common.notHeard', lang);
        void recRef.current.start();
      }
    }
  };

  // ── Speak prompt (and highlight options) on step arrival, then auto-listen or auto-advance ──
  useEffect(() => {
    if (waiting) return;
    touched.current = false;
    let alive = true;

    void (async () => {
      // Pre-fill Android SIM phone number on the phone step and read it aloud for 3s confirmation.
      if (stepId === 'phone') {
        const detected = await detectPhoneNumber().catch(() => null);
        const d = detected ? normalizePhone(detected) : null;
        if (d && alive) {
          setFieldText(d);
          const formattedPhone = `${d.slice(0, 5)} ${d.slice(5)}`;
          await startConfirm({
            value: d,
            displayText: `+91 ${formattedPhone}`,
            readbackText: textFor('onb.phone.readback', lang, { phone: formattedPhone }),
            onAccept: () => commitPhone(d),
            onRejectSayIds: ['onb.phone.ask'],
          });
          return;
        }
      }

      setSpeaking(true);
      if (voiceCheckLang) {
        const askId = step.voiceCheck?.askLineId ?? 'onb.voiceCheck.ask';
        await speakLine(askId, voiceCheckLang);
        const ynIds = ['common.yes', 'common.no'] as const;
        for (let i = 0; i < ynIds.length; i++) {
          if (!alive || touched.current) return;
          setActiveTile(i);
          await speakLine(ynIds[i]!, voiceCheckLang);
        }
        if (alive) setActiveTile(-1);
      } else if (stepId === 'language') {
        for (let i = 0; i < step.input.tiles.length; i++) {
          if (!alive || touched.current) return;
          setActiveTile(i);
          const tile = step.input.tiles[i]!;
          if (tile.spokenLineId) await speakLine(tile.spokenLineId, tile.key as LangCode);
        }
        if (alive) setActiveTile(-1);
      } else {
        const params = stepId === 'asha_intro' ? { asha_name: ashaName } : undefined;
        for (const id of step.prompt.lineIds) {
          if (!alive || touched.current) return;
          await speakLine(id, lang, params);
        }
      }
      if (!alive) return;
      setSpeaking(false);

      if (voiceCheckLang) {
        if (!touched.current) void recRef.current.start();
      } else if (step.type === 'info') {
        infoTimer.current = setTimeout(() => {
          if (!alive) return;
          if (stepId === 'login_success') goStep('asha_intro');
          else router.replace('/home');
        }, infoScreenAutoAdvanceMs);
      } else if (step.input.voice && !touched.current) {
        void recRef.current.start();
      }
    })();

    return () => {
      alive = false;
      clearTimers();
      stopSpeaking();
      recRef.current?.cancel();
      setActiveTile(-1);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepId, waiting, lang, voiceCheckLang, langResetNonce]);

  // ── Waiting screen ("Not now / Later") ──
  if (waiting) {
    return (
      <Screen>
        <Centered>
          <Prompt text={textFor('onb.consent.later', lang)} mood="supportive" onReplay={() => void speakLine('onb.consent.later', lang)} />
          <BigButton label={lineText('ui.start', lang)} icon="▶" onPress={() => goStep('intro_consent')} />
        </Centered>
      </Screen>
    );
  }

  const langTapLocked = stepId === 'language' && !voiceCheckLang && !langTapEnabled && rec.phase !== 'denied';
  const activeLangTile = stepId === 'language' && !voiceCheckLang && activeTile >= 0 ? step.input.tiles[activeTile] : null;
  const promptText = voiceCheckLang
    ? textFor(step.voiceCheck?.askLineId ?? 'onb.voiceCheck.ask', voiceCheckLang)
    : stepId === 'language'
      ? (activeLangTile?.spokenLineId
        ? textFor(activeLangTile.spokenLineId, activeLangTile.key as LangCode)
        : textFor('onb.lang.en', 'en'))
      : step.prompt.lineIds.map((id) => textFor(id, lang, stepId === 'asha_intro' ? { asha_name: ashaName } : undefined)).join('\n\n');

  const progress = { done: step.ui.progress.step, total: step.ui.progress.total };

  const onSubmitTyped = async () => {
    if (langTapLocked) return;
    touched.current = true;
    stopSpeaking();
    if (voiceCheckLang) {
      const yn = parseYesNo(fieldText);
      if (yn === 'yes' || yn === 'no') await handleVoiceCheckChoice(yn);
    } else if (stepId === 'language') {
      const code = matchLanguage(fieldText);
      if (code) await commitLanguage(code);
    } else if (stepId === 'intro_consent') {
      const reply = parseConsentReply(fieldText);
      if (reply) await commitConsent(reply);
    } else if (stepId === 'name') {
      const n = parseName(fieldText);
      if (n) await commitName(n);
    } else if (stepId === 'phone') {
      const d = normalizePhone(fieldText);
      if (d) await commitPhone(d);
    } else if (stepId === 'months') {
      const m = parseMonths(fieldText);
      if (m) await commitMonths(m);
    }
  };

  return (
    <Screen
      progress={progress}
      onBack={step.ui.showBack ? () => {
        if (stepId === 'intro_consent') goStep('language');
        else if (stepId === 'name') goStep('intro_consent');
        else if (stepId === 'phone') goStep('name');
        else if (stepId === 'months') goStep('phone');
        else if (stepId === 'lmp_month') goStep('months');
      } : undefined}
      footer={
        step.input.voice ? (
          <MicButton
            phase={rec.phase}
            level={rec.level}
            onPress={() => { touched.current = true; stopSpeaking(); setPaused(false); void rec.start(); }}
            label={rec.phase === 'listening' ? lineText('ui.listening', activeLang) : ''}
          />
        ) : undefined
      }
    >
      <Prompt
        text={confirming ? confirming.readbackText : promptText}
        mood={speaking ? 'speaking' : rec.phase === 'listening' ? 'listening' : (step.ui.avatarMood as 'welcoming' | 'happy' | 'supportive' | 'speaking')}
        onReplay={() => void speakText(confirming ? confirming.readbackText : promptText, activeLang)}
      />

      {confirming ? (
        <View style={j.confirmBox}>
          <Text style={[j.confirmValue, scriptFontStyle(lang, { heading: true })]}>{confirming.displayText}</Text>
        </View>
      ) : null}

      {step.input.textField.enabled && !confirming ? (
        stepId === 'phone' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontSize: 24, fontWeight: '700', color: colors.navy }}>+91</Text>
            <Field
              big
              style={{ flex: 1 }}
              value={fieldText}
              onChangeText={(t) => { touched.current = true; setFieldText(t.replace(/[^\d ]/g, '').slice(0, 12)); setError(null); }}
              keyboardType="phone-pad"
              placeholder={step.input.textField.placeholder ?? '98765 43210'}
              testID="onb-phone"
              onSubmitEditing={() => void onSubmitTyped()}
            />
          </View>
        ) : (
          <Field
            value={fieldText}
            editable={!langTapLocked}
            onChangeText={(t) => {
              if (langTapLocked) return;
              touched.current = true;
              setFieldText(t);
              setError(null);
            }}
            keyboardType={step.input.textField.keyboard === 'numeric' ? 'number-pad' : 'default'}
            maxLength={step.input.textField.maxLength ?? 80}
            placeholder={step.input.textField.placeholder}
            autoCapitalize="words"
            testID={`onb-${voiceCheckLang ? 'voiceCheck' : stepId}`}
            onSubmitEditing={() => void onSubmitTyped()}
          />
        )
      ) : null}

      {voiceCheckLang && !confirming ? (
        <Tiles columns={2}>
          <Tile
            testID="tile-voiceCheck-yes"
            label={lineText('common.yes', voiceCheckLang)}
            tone="yes"
            active={activeTile === 0}
            onPress={() => void handleVoiceCheckChoice('yes')}
          />
          <Tile
            testID="tile-voiceCheck-no"
            label={lineText('common.no', voiceCheckLang)}
            tone="no"
            active={activeTile === 1}
            onPress={() => void handleVoiceCheckChoice('no')}
          />
        </Tiles>
      ) : step.input.tiles.length > 0 && !confirming ? (
        <Tiles columns={stepId === 'months' || stepId === 'lmp_month' ? 3 : 2}>
          {step.input.tiles.map((t, i) => {
            const label = t.labelLineId ? textFor(t.labelLineId, lang) : (t.label ?? t.key);
            return (
              <Tile
                key={t.key}
                testID={`tile-${stepId}-${t.key}`}
                label={label}
                sub={t.sub}
                icon={t.icon}
                active={activeTile === i}
                disabled={langTapLocked}
                onPress={() => {
                  if (langTapLocked) return;
                  touched.current = true;
                  stopSpeaking();
                  setActiveTile(-1);
                  if (stepId === 'language') void commitLanguage(t.key as LangCode);
                  else if (stepId === 'intro_consent') void commitConsent(t.key as 'yes' | 'later' | 'why');
                  else if (stepId === 'months') {
                    if (t.key === 'unknown') goStep('lmp_month');
                    else void commitMonths(Number(t.key));
                  } else if (stepId === 'lmp_month') {
                    if (t.key === 'unknown') void commitMonths(5);
                    else void commitMonths(approxMonthFromLmpMonth(Number(t.key), todayIso()));
                  }
                }}
              />
            );
          })}
        </Tiles>
      ) : null}

      {paused ? <Text style={[s.heard, scriptFontStyle(activeLang)]}>{lineText('common.waiting', activeLang)}</Text> : null}
      {error ? <Text style={[s.heard, { color: colors.redText }]}>{error}</Text> : null}
    </Screen>
  );
}

const j = StyleSheet.create({
  confirmBox: { backgroundColor: colors.white, borderRadius: radius.card, padding: space.lg, gap: space.md, alignItems: 'center' },
  confirmValue: { ...typography.h2, color: colors.navy, textAlign: 'center' },
});
