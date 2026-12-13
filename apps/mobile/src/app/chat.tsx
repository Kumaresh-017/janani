import { colors, LANGS, radius, scriptFontStyle, space, type LangCode } from '@janani/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { a, Chip, goToAshaHome, Header } from '@/asha/ui';
import { api, ApiError, type ChatMsg } from '@/lib/api';
import { enqueue } from '@/lib/outbox';
import { useLang, useSession } from '@/lib/session';
import { useRealtimeChat } from '@/lib/useRealtimeChat';
import { BigButton, Field, lineText, MicButton, toast, Toaster } from '@/ui/kit';
import { say, speakText, stopSpeaking } from '@/voice/player';
import { useVoiceRecorder } from '@/voice/recorder';
import { useLiveSpeech } from '@/voice/useLiveSpeech';
import { hasLiveSpeech } from '../../modules/live-speech';

const QUICK = ['chat.quick.coming', 'chat.quick.phcTomorrow', 'chat.quick.bringCard', 'chat.quick.callMe', 'chat.quick.wellDone'];

const SEND_LABEL: Record<LangCode, string> = {
  en: 'Send',
  hi: 'भेजें',
  kn: 'ಕಳುಹಿಸಿ',
  ta: 'அனுப்பு',
  mr: 'पाठवा',
};

const MSG_PLACEHOLDER: Record<LangCode, string> = {
  en: 'Speak or type a message…',
  hi: 'बोलें या संदेश लिखें…',
  kn: 'ಮಾತನಾಡಿ ಅಥವಾ ಸಂದೇಶ ಬರೆಯಿರಿ…',
  ta: 'பேசுங்கள் அல்லது செய்தி எழுதுங்கள்…',
  mr: 'बोला किंवा संदेश लिहा…',
};

/**
 * Real-time translated chat, Mother ↔ ASHA.
 * - Messages transfer live over Supabase Realtime with zero polling lag.
 * - Every message is displayed exclusively in the viewer's own selected language.
 * - Tapping any message speaks it aloud in the viewer's language (tap again to stop).
 * - Entering chat enables the live mic after 500 ms; live transcript streams into the text box.
 * - If silent for 10 s, mic stops until tapped; after speaking + 2 s silence, message auto-sends.
 */
export default function Chat() {
  const { me } = useSession();
  const lang: LangCode = useLang();
  const font = scriptFontStyle(lang);
  const isAsha = me?.role === 'asha';
  const myRole = isAsha ? 'asha' : 'mother';
  const { motherId } = useLocalSearchParams<{ motherId?: string }>();
  const resolvedMotherId = motherId ?? me?.mother?.id;

  const { thread: t, appendMessage } = useRealtimeChat({
    motherId: resolvedMotherId,
    lang,
    role: myRole,
  });

  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState<string | null>(null); // optimistic pending bubble
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const scroll = useRef<{ scrollToEnd: (opts?: { animated?: boolean }) => void } | null>(null);
  const prevLen = useRef(0);
  const sendingRef = useRef(false);

  const textFor = useCallback((m: ChatMsg): string => {
    if (m.orig_lang === lang) return m.orig_text;
    return m.translations?.[lang] ?? m.orig_text;
  }, [lang]);

  const send = useCallback(async (rawText: string, from: LangCode = lang, urgent?: boolean) => {
    const text = rawText.trim();
    if (!text || sendingRef.current) return;
    sendingRef.current = true;
    setBusy(true);
    setSending(text);
    setDraft('');
    stopSpeaking();
    try {
      const r = await api.chatSend({ motherId: resolvedMotherId, text, lang: from, urgent });
      if (r.message) appendMessage(r.message);
      if (!isAsha && r.danger) void say('danger.ashaTold', lang);
    } catch (e) {
      if (e instanceof ApiError && e.status > 0 && e.status < 500) {
        if (isAsha) { toast(`Not sent: ${e.code}`); Alert.alert('Not sent', e.code); }
        return;
      }
      enqueue({ kind: 'chat.send', at: new Date().toISOString(), body: { motherId: resolvedMotherId, text, lang: from, urgent } });
      if (!isAsha) void say('common.offline', lang);
      else { toast('Saved — will send when the internet is back.'); Alert.alert('Saved', 'It will be sent when the internet is back.'); }
    } finally {
      sendingRef.current = false;
      setBusy(false);
      setSending(null);
    }
  }, [appendMessage, isAsha, lang, resolvedMotherId]);

  // Primary voice input: on-device streaming SpeechRecognizer with live word-by-word transcript.
  const live = useLiveSpeech({
    locale: LANGS[lang].sarvam,
    noSpeechMs: 10_000,
    silenceMs: 2_000,
    onPartial: (text) => setDraft(text),
    onFinal: (text) => {
      if (text) void send(text, lang);
      // If null (10 s with no speech), stay idle — user must tap the mic button to speak.
    },
  });

  // Fallback for platforms without native LiveSpeech (e.g. iOS simulator).
  const fallbackMic = useVoiceRecorder(async (rec) => {
    if (!rec) return;
    setThinking(true);
    try {
      const { text } = await api.stt(rec.uri, lang);
      if (text.trim()) {
        setDraft(text);
        await send(text, lang);
      }
    } catch {
      if (!isAsha) void say('common.notHeard', lang);
      else toast('Could not hear that. Please try again.');
    } finally {
      setThinking(false);
    }
  });

  // Auto-enable the mic 500 ms after entering the chat screen.
  useEffect(() => {
    if (!hasLiveSpeech) return;
    const timer = setTimeout(() => {
      void live.start(10_000);
    }, 500);
    return () => {
      clearTimeout(timer);
      live.cancel();
      stopSpeaking();
    };
    // Run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Scroll to bottom when new messages arrive or when sending an optimistic message.
  useEffect(() => {
    const len = (t?.messages.length ?? 0) + (sending ? 1 : 0);
    if (len > prevLen.current) {
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    }
    prevLen.current = len;
  }, [t?.messages.length, sending]);

  // Tap any message bubble to hear it aloud in the user's selected language; tap again to stop.
  const play = (m: ChatMsg) => {
    if (hasLiveSpeech) live.cancel();
    if (playingId === m.id) {
      stopSpeaking();
      setPlayingId(null);
      return;
    }
    stopSpeaking();
    setPlayingId(m.id);
    const done = () => setPlayingId((cur) => (cur === m.id ? null : cur));
    void speakText(textFor(m), lang).finally(done);
  };

  const onMicPress = () => {
    stopSpeaking();
    setPlayingId(null);
    if (hasLiveSpeech) void live.start(10_000);
    else void fallbackMic.start();
  };

  const micPhase = thinking || busy ? 'thinking' : hasLiveSpeech ? live.phase : fallbackMic.phase;
  const micLevel = hasLiveSpeech ? live.level : fallbackMic.level;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: isAsha ? colors.ashaBg : colors.cream }} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Header
          title={`💬 ${isAsha ? t?.motherName ?? '' : t?.ashaName ?? 'ASHA'}`}
          onBack={() => {
            if (hasLiveSpeech) live.cancel();
            stopSpeaking();
            if (isAsha) goToAshaHome();
            else if (router.canGoBack()) router.back();
            else router.replace('/home');
          }}
        />
        <ScrollView
          ref={scroll as never}
          contentContainerStyle={{ padding: space.lg, gap: space.sm, flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
        >
          {t?.messages.map((m) => {
            const mine = m.sender_role === myRole;
            return (
              <Pressable
                key={m.id}
                onPress={() => play(m)}
                style={[c.msg, mine ? c.mine : c.theirs, m.urgent && c.urgent, playingId === m.id && c.playing]}
                accessibilityRole="button"
                accessibilityHint="Plays message aloud"
              >
                <Text style={[c.text, font]}>{textFor(m)}</Text>
                <Text style={c.meta}>
                  {playingId === m.id ? '▶️ Playing…' : '🔊'}{' '}
                  {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {mine && m.read_at ? ' ✓✓' : ''}
                </Text>
              </Pressable>
            );
          })}
          {sending ? (
            <View style={[c.msg, c.mine, c.pending]}>
              <Text style={[c.text, font]}>{sending}</Text>
              <Text style={c.meta}>Sending…</Text>
            </View>
          ) : null}
        </ScrollView>

        <View style={c.bar}>
          {isAsha ? (
            <ScrollView horizontal contentContainerStyle={a.chips} showsHorizontalScrollIndicator={false}>
              {QUICK.map((q) => (
                <Chip key={q} label={lineText(q, lang)} onPress={() => void send(lineText(q, lang), lang)} />
              ))}
            </ScrollView>
          ) : null}

          <View style={c.inputRow}>
            <Field
              placeholder={MSG_PLACEHOLDER[lang]}
              value={draft}
              onChangeText={setDraft}
              style={[c.field, font]}
              multiline
            />
            <MicButton phase={micPhase} level={micLevel} label="" onPress={onMicPress} />
          </View>

          {draft.trim().length > 0 ? (
            <BigButton label={SEND_LABEL[lang]} busy={busy} onPress={() => void send(draft, lang)} />
          ) : null}
        </View>
      </KeyboardAvoidingView>
      <Toaster />
    </SafeAreaView>
  );
}

const c = StyleSheet.create({
  msg: { maxWidth: '85%', padding: space.md, borderRadius: radius.tile },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.greenLight },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.white },
  urgent: { borderWidth: 2, borderColor: colors.red },
  playing: { borderWidth: 2, borderColor: colors.saffron, backgroundColor: colors.amberLight },
  pending: { opacity: 0.6 },
  text: { fontSize: 18, color: colors.navy },
  meta: { fontSize: 12, color: colors.textMuted, marginTop: 4 },
  bar: { padding: space.md, gap: space.sm, alignItems: 'stretch' },
  inputRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  field: { flex: 1 },
});
