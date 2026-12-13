import { colors, ENDPOINT_DEFAULTS, isSosCategory, LANGS, radius, scriptFontStyle, space, type LangCode } from '@janani/shared';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '@/lib/api';
import { logger } from '@/lib/log';
import { useLang } from '@/lib/session';
import { BigButton, Field, lineText, MicButton } from '@/ui/kit';
import { say, speakText, stopSpeaking } from '@/voice/player';
import { useVoiceRecorder } from '@/voice/recorder';
import { useLiveSpeech } from '@/voice/useLiveSpeech';
import { hasLiveSpeech } from '../../modules/live-speech';

type AskTurn = {
  id: string;
  role: 'mother' | 'janani';
  text: string;
  lineId?: string;
  handoffSent?: boolean;
};

const SEND_LABEL: Record<LangCode, string> = {
  en: 'Send',
  hi: 'भेजें',
  kn: 'ಕಳುಹಿಸಿ',
  ta: 'அனுப்பு',
  mr: 'पाठवा',
};

const ASK_PLACEHOLDER: Record<LangCode, string> = {
  en: 'Speak or type your question…',
  hi: 'बोलें या अपना सवाल लिखें…',
  kn: 'ಮಾತನಾಡಿ ಅಥವಾ ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಬರೆಯಿರಿ…',
  ta: 'பேசுங்கள் அல்லது உங்கள் கேள்வியை எழுதுங்கள்…',
  mr: 'बोला किंवा तुमचा प्रश्न लिहा…',
};

const HANDOFF_BADGE: Record<LangCode, string> = {
  en: '✓ Sent to your ASHA in chat',
  hi: '✓ आपकी आशा दीदी को चैट में भेज दिया गया',
  kn: '✓ ನಿಮ್ಮ ಆಶಾ ಕಾರ್ಯಕರ್ತೆಗೆ ಚಾಟ್‌ನಲ್ಲಿ ತಿಳಿಸಲಾಗಿದೆ',
  ta: '✓ உங்கள் ஆஷாவுக்கு சாட்டில் அனுப்பப்பட்டது',
  mr: '✓ तुमच्या आशाताईंना चॅटमध्ये कळवले आहे',
};

const TITLE_LABEL: Record<LangCode, string> = {
  en: 'Ask Janani',
  hi: 'जननी से पूछें',
  kn: 'ಜನನಿಯನ್ನು ಕೇಳಿ',
  ta: 'ஜனனியிடம் கேளுங்கள்',
  mr: 'जननीला विचारा',
};

/**
 * Ask Janani — multi-turn voice-first chat (AGENTS.md voice-first rules):
 * - Speaks the opening prompt, then auto-enables listening (10 s no-speech, 2 s silence).
 * - If no speech after 10 s, re-asks once and waits another 10 s; then leaves mic/field as fallbacks.
 * - Live word-by-word transcript appears in the text field.
 * - Handles government schemes enquiries (powered by Claude + saved script) as well as reviewed FAQs
 *   and deterministic danger-sign safety checks.
 */
export default function Ask() {
  const lang = useLang();
  const font = scriptFontStyle(lang);

  const [turns, setTurns] = useState<AskTurn[]>(() => [
    { id: 'welcome', role: 'janani', text: lineText('ask.prompt', lang), lineId: 'ask.prompt' },
  ]);
  const [draft, setDraft] = useState('');
  const [danger, setDanger] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const scroll = useRef<{ scrollToEnd: (opts?: { animated?: boolean }) => void } | null>(null);
  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  const handoffSentRef = useRef(false);
  const repromptedRef = useRef(false);
  const turnsRef = useRef<AskTurn[]>(turns);
  turnsRef.current = turns;

  const startAutoListenRef = useRef<() => void>(() => {});

  const appendTurn = useCallback((turn: AskTurn) => {
    setTurns((prev) => [...prev, turn]);
  }, []);

  const speakAndThenListen = useCallback(
    async (opts: { text: string; lineId?: string; shouldListen: boolean }) => {
      if (!mountedRef.current) return;
      if (opts.lineId) {
        await say(opts.lineId, lang);
      } else {
        await speakText(opts.text, lang);
      }
      if (!mountedRef.current || !opts.shouldListen || !hasLiveSpeech) return;
      repromptedRef.current = false;
      startAutoListenRef.current();
    },
    [lang],
  );

  const submitQuestion = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || busyRef.current) return;
      busyRef.current = true;
      setThinking(true);
      setDraft('');
      stopSpeaking();

      const priorHistory = turnsRef.current
        .filter((t) => t.id !== 'welcome')
        .slice(-16)
        .map((t) => ({ role: t.role, text: t.text }));

      appendTurn({ id: `m-${Date.now()}`, role: 'mother', text });

      try {
        const r = await api.ask(text, lang, {
          history: priorHistory,
          handoffAlreadySent: handoffSentRef.current,
        });
        logger.info('app', 'ask', { category: r.category, faq: r.faq, handoffSent: r.handoffSent });

        if (r.handoffSent) handoffSentRef.current = true;

        if (r.danger) {
          setDanger(r.danger);
          const replyText = lineText('danger.overlay', lang);
          appendTurn({ id: `j-${Date.now()}`, role: 'janani', text: replyText, lineId: 'danger.overlay' });
          void speakAndThenListen({ text: replyText, lineId: 'danger.overlay', shouldListen: false });
        } else if (r.safety === 'selfHarm') {
          const replyText = lineText('checkin.selfHarm', lang);
          appendTurn({ id: `j-${Date.now()}`, role: 'janani', text: replyText, lineId: 'checkin.selfHarm' });
          void speakAndThenListen({ text: replyText, lineId: 'checkin.selfHarm', shouldListen: false });
        } else if (r.category === 'scheme' && r.reply) {
          appendTurn({
            id: `j-${Date.now()}`,
            role: 'janani',
            text: r.reply,
            handoffSent: !!r.handoffSent,
          });
          void speakAndThenListen({ text: r.reply, shouldListen: !r.closing && !r.escalate });
        } else if (r.faq) {
          const lineId = `${r.faq}.a`;
          const replyText = lineText(lineId, lang);
          appendTurn({ id: `j-${Date.now()}`, role: 'janani', text: replyText, lineId });
          void speakAndThenListen({ text: replyText, lineId, shouldListen: true });
        } else if (r.category === 'tell_asha') {
          const replyText = lineText('chat.tellAsha', lang);
          appendTurn({ id: `j-${Date.now()}`, role: 'janani', text: replyText, lineId: 'chat.tellAsha', handoffSent: true });
          void speakAndThenListen({ text: replyText, lineId: 'chat.tellAsha', shouldListen: true });
        } else if (r.escalate) {
          const lineId = r.category === 'medicine' ? 'common.medical' : 'ask.symptom';
          const replyText = lineText(lineId, lang);
          appendTurn({ id: `j-${Date.now()}`, role: 'janani', text: replyText, lineId });
          void speakAndThenListen({ text: replyText, lineId, shouldListen: false });
        } else {
          const replyText = lineText('ask.dontKnow', lang);
          appendTurn({ id: `j-${Date.now()}`, role: 'janani', text: replyText, lineId: 'ask.dontKnow' });
          void speakAndThenListen({ text: replyText, lineId: 'ask.dontKnow', shouldListen: true });
        }
      } catch {
        const replyText = lineText('ask.offline', lang);
        appendTurn({ id: `j-${Date.now()}`, role: 'janani', text: replyText, lineId: 'ask.offline' });
        void speakAndThenListen({ text: replyText, lineId: 'ask.offline', shouldListen: false });
      } finally {
        busyRef.current = false;
        setThinking(false);
      }
    },
    [appendTurn, lang, speakAndThenListen],
  );

  // Primary voice input: streaming SpeechRecognizer with live word-by-word transcript in Field.
  const live = useLiveSpeech({
    locale: LANGS[lang].sarvam,
    noSpeechMs: ENDPOINT_DEFAULTS.noSpeechMs,
    silenceMs: ENDPOINT_DEFAULTS.silenceMs,
    onPartial: (text) => setDraft(text),
    onFinal: (text) => {
      if (text) {
        repromptedRef.current = false;
        void submitQuestion(text);
        return;
      }
      // Rule 6: if silent for 10 s on first attempt, re-ask once and listen another 10 s; then stop.
      if (!repromptedRef.current && mountedRef.current && !busyRef.current) {
        repromptedRef.current = true;
        const lastJanani = [...turnsRef.current].reverse().find((t) => t.role === 'janani');
        const reprompt = lastJanani?.lineId
          ? say(lastJanani.lineId, lang)
          : say('ask.prompt', lang);
        void reprompt.then(() => {
          if (mountedRef.current && !busyRef.current) {
            void live.start(ENDPOINT_DEFAULTS.noSpeechMs);
          }
        });
      }
    },
  });

  startAutoListenRef.current = () => {
    if (!hasLiveSpeech || busyRef.current || !mountedRef.current) return;
    void live.start(ENDPOINT_DEFAULTS.noSpeechMs);
  };

  // Fallback for devices without native LiveSpeech (e.g. iOS simulator).
  const fallbackMic = useVoiceRecorder(async (rec) => {
    if (!rec) {
      void say('common.notHeard', lang);
      return;
    }
    setThinking(true);
    try {
      const { text } = await api.stt(rec.uri, lang);
      if (text.trim()) {
        setDraft(text);
        await submitQuestion(text);
      } else {
        void say('common.notHeard', lang);
      }
    } catch {
      void say('ask.offline', lang);
    } finally {
      setThinking(false);
    }
  });

  // Speak opening prompt on mount, then auto-enable listening.
  useEffect(() => {
    mountedRef.current = true;
    void speakAndThenListen({
      text: lineText('ask.prompt', lang),
      lineId: 'ask.prompt',
      shouldListen: true,
    });
    return () => {
      mountedRef.current = false;
      live.cancel();
      stopSpeaking();
    };
    // Run once on mount / language change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  // Keep latest message scrolled into view.
  useEffect(() => {
    const t = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(t);
  }, [turns.length, thinking]);

  const playTurn = (turn: AskTurn) => {
    if (hasLiveSpeech) live.cancel();
    if (playingId === turn.id) {
      stopSpeaking();
      setPlayingId(null);
      return;
    }
    stopSpeaking();
    setPlayingId(turn.id);
    const done = () => setPlayingId((cur) => (cur === turn.id ? null : cur));
    const p = turn.lineId ? say(turn.lineId, lang) : speakText(turn.text, lang);
    void p.finally(done);
  };

  const onMicPress = () => {
    stopSpeaking();
    setPlayingId(null);
    repromptedRef.current = true;
    if (hasLiveSpeech) void live.start(ENDPOINT_DEFAULTS.noSpeechMs);
    else void fallbackMic.start();
  };

  const goBack = () => {
    if (hasLiveSpeech) live.cancel();
    stopSpeaking();
    if (router.canGoBack()) router.back();
    else router.replace('/home');
  };

  const micPhase = thinking ? 'thinking' : hasLiveSpeech ? live.phase : fallbackMic.phase;
  const micLevel = hasLiveSpeech ? live.level : fallbackMic.level;

  return (
    <SafeAreaView style={st.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={st.header}>
          <Pressable onPress={goBack} style={st.headerBtn} accessibilityRole="button">
            <Text style={[st.headerBack, font]}>← {lineText('ui.close', lang)}</Text>
          </Pressable>
          <Text style={[st.headerTitle, font]} numberOfLines={1}>
            🎙️ {TITLE_LABEL[lang]}
          </Text>
          <View style={st.headerSpacer} />
        </View>

        <ScrollView
          ref={scroll as never}
          contentContainerStyle={st.list}
          keyboardShouldPersistTaps="handled"
        >
          {turns.map((turn) => {
            const mine = turn.role === 'mother';
            return (
              <Pressable
                key={turn.id}
                onPress={() => playTurn(turn)}
                style={[st.bubble, mine ? st.mine : st.janani, playingId === turn.id && st.playing]}
                accessibilityRole="button"
                accessibilityHint="Plays message aloud"
              >
                <Text style={[st.bubbleText, font]}>{turn.text}</Text>
                {turn.handoffSent ? (
                  <Pressable
                    onPress={() => {
                      live.cancel();
                      stopSpeaking();
                      router.push('/chat');
                    }}
                    style={st.handoffBadge}
                    accessibilityRole="button"
                  >
                    <Text style={[st.handoffText, font]}>{HANDOFF_BADGE[lang]} →</Text>
                  </Pressable>
                ) : null}
                <Text style={st.meta}>{playingId === turn.id ? '▶️ Playing…' : '🔊'}</Text>
              </Pressable>
            );
          })}

          {thinking ? (
            <View style={[st.bubble, st.janani, st.pending]}>
              <Text style={[st.bubbleText, font]}>{lineText('ask.checking', lang)}</Text>
            </View>
          ) : null}

          {danger ? (
            <Pressable
              onPress={() => {
                live.cancel();
                stopSpeaking();
                router.replace({ pathname: '/sos', params: isSosCategory(danger) ? { cat: danger } : {} });
              }}
              style={st.sosBtn}
              accessibilityRole="button"
            >
              <Text style={st.sosText}>🆘 {lineText('ui.sos', lang)}</Text>
            </Pressable>
          ) : null}
        </ScrollView>

        <View style={st.bar}>
          <Field
            placeholder={ASK_PLACEHOLDER[lang]}
            value={draft}
            onChangeText={(text) => {
              if (hasLiveSpeech && live.phase === 'listening') live.cancel();
              setDraft(text);
            }}
            style={[st.field, micPhase === 'listening' && st.fieldListening, font]}
            multiline
            testID="ask-transcript"
          />

          <View style={st.controls}>
            <MicButton
              phase={micPhase}
              level={micLevel}
              label={micPhase === 'listening' ? lineText('ui.listening', lang) : ''}
              onPress={onMicPress}
            />
          </View>

          {draft.trim().length > 0 ? (
            <BigButton
              label={SEND_LABEL[lang]}
              busy={thinking}
              onPress={() => {
                if (hasLiveSpeech) live.cancel();
                void submitQuestion(draft);
              }}
            />
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.sand,
  },
  headerBtn: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 6 },
  headerBack: { fontSize: 16, fontWeight: '600', color: colors.navy },
  headerTitle: { fontSize: 18, fontWeight: '700', color: colors.navy, flex: 1, textAlign: 'center' },
  headerSpacer: { width: 64 },
  list: { padding: space.lg, gap: space.sm, flexGrow: 1 },
  bubble: { maxWidth: '88%', padding: space.md, borderRadius: radius.tile },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.greenLight },
  janani: { alignSelf: 'flex-start', backgroundColor: colors.white },
  playing: { borderWidth: 2, borderColor: colors.saffron, backgroundColor: colors.amberLight },
  pending: { opacity: 0.7 },
  bubbleText: { fontSize: 18, color: colors.navy, lineHeight: 26 },
  meta: { fontSize: 12, color: colors.textMuted, marginTop: 4 },
  handoffBadge: {
    marginTop: space.sm,
    backgroundColor: colors.greenLight,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    alignSelf: 'flex-start',
  },
  handoffText: { fontSize: 14, fontWeight: '700', color: colors.greenText },
  sosBtn: {
    backgroundColor: colors.red,
    borderRadius: 28,
    paddingVertical: 22,
    alignItems: 'center',
    marginTop: space.md,
  },
  sosText: { color: colors.white, fontSize: 26, fontWeight: '900' },
  bar: {
    padding: space.md,
    gap: space.sm,
    backgroundColor: colors.cream,
    borderTopWidth: 1,
    borderTopColor: colors.sand,
  },
  controls: { alignItems: 'center' },
  field: {
    width: '100%',
    minHeight: 56,
    maxHeight: 120,
    borderRadius: radius.card,
    paddingVertical: space.sm,
    textAlignVertical: 'center',
  },
  fieldListening: {
    borderColor: colors.saffron,
    backgroundColor: colors.amberLight,
  },
});
