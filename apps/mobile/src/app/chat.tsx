import { colors, isLangCode, radius, space, type LangCode } from '@janani/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { a, Chip, Header } from '@/asha/ui';
import { api, ApiError, type ChatThread } from '@/lib/api';
import { enqueue, flush, pending } from '@/lib/outbox';
import { useLang, useSession } from '@/lib/session';
import { BigButton, Field, lineText, MicButton, toast, Toaster } from '@/ui/kit';
import { say, speakText, stopSpeaking } from '@/voice/player';
import { useVoiceRecorder } from '@/voice/recorder';

const QUICK = ['chat.quick.coming', 'chat.quick.phcTomorrow', 'chat.quick.bringCard', 'chat.quick.callMe', 'chat.quick.wellDone'];

/**
 * Chat, mother ↔ ASHA (docs/user-flows.md §6). Voice first: the mic transcribes; the ASHA sees
 * her transcript before sending. Each side reads/hears the message in their own language.
 */
export default function Chat() {
  const { me } = useSession();
  const myLang = useLang();
  const isAsha = me?.role === 'asha';
  const { motherId } = useLocalSearchParams<{ motherId?: string }>();
  const [t, setT] = useState<ChatThread | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState<string | null>(null); // optimistic pending bubble
  const [playingId, setPlayingId] = useState<string | null>(null);
  const scroll = useRef<{ scrollToEnd: () => void } | null>(null);
  const prevLen = useRef(0);
  const autoSpokenId = useRef<string | null>(null);
  const lang: LangCode = t && isLangCode(t.lang) ? t.lang : myLang;

  const load = useCallback(async () => {
    try {
      if (pending().length) await flush();
      setT(await api.chat(motherId));
    } catch { /* offline: keep */ }
  }, [motherId]);
  useEffect(() => { void load(); const i = setInterval(load, 2000); return () => { clearInterval(i); stopSpeaking(); }; }, [load]);

  const textFor = (m: ChatThread['messages'][number]) => m.orig_lang === lang ? m.orig_text : (m.translations[lang] ?? m.orig_text);
  const play = (m: ChatThread['messages'][number]) => {
    stopSpeaking(); // tapping a bubble stops whatever is playing
    const mine = m.sender_role === (isAsha ? 'asha' : 'mother');
    setPlayingId(m.id);
    const done = () => setPlayingId((cur) => (cur === m.id ? null : cur));
    if (!mine && !isAsha && t?.ashaName) void say('chat.from', lang, { asha: t.ashaName }).then(() => speakText(textFor(m), lang)).finally(done);
    else void speakText(textFor(m), lang).finally(done);
  };

  // Auto-play the newest incoming ASHA message on the mother's phone.
  useEffect(() => {
    if (isAsha || !t?.messages.length) return;
    const last = t.messages[t.messages.length - 1]!;
    if (last.sender_role === 'asha' && autoSpokenId.current && autoSpokenId.current !== last.id) play(last);
    if (last.sender_role === 'asha') autoSpokenId.current = last.id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.messages.length]);

  // Scroll to bottom only when a new message arrives (not on every 2 s poll).
  useEffect(() => {
    const len = (t?.messages.length ?? 0) + (sending ? 1 : 0);
    if (len > prevLen.current) scroll.current?.scrollToEnd();
    prevLen.current = len;
  }, [t?.messages.length, sending]);

  const send = async (text: string, from: string = lang, urgent?: boolean) => {
    if (!text.trim()) return;
    setBusy(true);
    setSending(text);
    try {
      const r = await api.chatSend({ motherId, text, lang: from, urgent });
      setDraft('');
      if (!isAsha) void say(r.danger ? 'danger.ashaTold' : 'chat.sent', lang);
      await load();
    } catch (e) {
      // No internet: it waits in the outbox and goes when Home or this screen next reaches the server.
      if (e instanceof ApiError && e.status > 0 && e.status < 500) { if (isAsha) { toast(`Not sent: ${e.code}`); Alert.alert('Not sent', e.code); } return; }
      enqueue({ kind: 'chat.send', at: new Date().toISOString(), body: { motherId, text, lang: from, urgent } });
      setDraft('');
      if (!isAsha) void say('common.offline', lang); else { toast('Saved — will send when the internet is back.'); Alert.alert('Saved', 'It will be sent when the internet is back.'); }
    } finally { setBusy(false); setSending(null); }
  };

  const [thinking, setThinking] = useState(false);
  const mic = useVoiceRecorder(async (rec) => {
    if (!rec) return;
    setThinking(true);
    try {
      const { text } = await api.stt(rec.uri, lang);
      if (isAsha) setDraft(text); else await send(text);
    } catch {
      if (!isAsha) void say('common.notHeard', lang); else toast('Could not hear that. Please try again.');
    } finally { setThinking(false); }
  });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: isAsha ? colors.ashaBg : colors.cream }} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Header
          title={`💬 ${isAsha ? t?.motherName ?? '' : t?.ashaName ?? 'ASHA'}`}
          onBack={() => { stopSpeaking(); if (router.canGoBack()) router.back(); else router.replace(isAsha ? '/asha' : '/home'); }}
        />
        <ScrollView ref={scroll as never} contentContainerStyle={{ padding: space.lg, gap: space.sm }}>
          {t?.messages.map((m) => {
            const mine = m.sender_role === (isAsha ? 'asha' : 'mother');
            const translated = m.orig_lang !== lang;
            return (
              <Pressable key={m.id} onPress={() => play(m)} style={[c.msg, mine ? c.mine : c.theirs, m.urgent && c.urgent, playingId === m.id && c.playing]} accessibilityRole="button" accessibilityHint="Plays it">
                {translated ? <Text style={c.badge}>{m.orig_lang.toUpperCase()} → {lang.toUpperCase()}</Text> : null}
                <Text style={c.text}>{textFor(m)}</Text>
                {translated ? <Text style={c.orig}>{m.orig_text}</Text> : null}
                <Text style={c.meta}>{playingId === m.id ? '▶️ Playing…' : '🔊'} {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{mine && m.read_at ? ' ✓✓' : ''}</Text>
              </Pressable>
            );
          })}
          {sending ? (
            <View style={[c.msg, c.mine, c.pending]}>
              <Text style={c.text}>{sending}</Text>
              <Text style={c.meta}>Sending…</Text>
            </View>
          ) : null}
        </ScrollView>
        <View style={c.bar}>
          {isAsha ? (
            <>
              <ScrollView horizontal contentContainerStyle={a.chips} showsHorizontalScrollIndicator={false}>
                {QUICK.map((q) => (
                  // Send in the ASHA's OWN language so the server translates ASHA → mother and stores both.
                  <Chip key={q} label={lineText(q, 'en')} onPress={() => void send(lineText(q, lang), lang)} />
                ))}
              </ScrollView>
              <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                <Field placeholder="Message" value={draft} onChangeText={setDraft} style={{ flex: 1 }} multiline />
                <MicButton phase={thinking ? 'thinking' : mic.phase} level={mic.level} label="" onPress={() => { stopSpeaking(); void mic.start(); }} />
              </View>
              <BigButton label="Send" busy={busy} disabled={!draft.trim()} onPress={() => void send(draft)} />
            </>
          ) : (
            <MicButton phase={thinking || busy ? 'thinking' : mic.phase} level={mic.level} label={lineText('chat.tellAsha', lang)} onPress={() => { stopSpeaking(); void mic.start(); }} />
          )}
        </View>
      </KeyboardAvoidingView>
      <Toaster />
    </SafeAreaView>
  );
}

const c = StyleSheet.create({
  title: { fontSize: 22, fontWeight: '900', color: colors.navy, paddingHorizontal: space.lg, paddingTop: space.sm },
  msg: { maxWidth: '85%', padding: space.md, borderRadius: radius.tile },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.greenLight },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.white },
  urgent: { borderWidth: 2, borderColor: colors.red },
  playing: { borderWidth: 2, borderColor: colors.saffron, backgroundColor: colors.amberLight },
  pending: { opacity: 0.6 },
  badge: { fontSize: 11, fontWeight: '800', color: colors.textMuted, letterSpacing: 0.5, marginBottom: 2 },
  text: { fontSize: 18, color: colors.navy },
  orig: { fontSize: 14, color: colors.textMuted, fontStyle: 'italic', marginTop: 4 },
  meta: { fontSize: 12, color: colors.textMuted, marginTop: 4 },
  bar: { padding: space.md, gap: space.sm, alignItems: 'stretch' },
});
