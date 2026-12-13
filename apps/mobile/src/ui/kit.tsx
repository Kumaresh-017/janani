import { colors, radius, resolveLine, scriptFontStyle, shadow, space, touch, typography, type LangCode } from '@janani/shared';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { env } from '@/lib/env';
import { useLang } from '@/lib/session';
import type { MicPhase } from '@/voice/recorder';

/** Text of a line in her language (the screen always shows what Janani says). */
export function lineText(id: string, lang: LangCode, params?: Record<string, string | number>): string {
  return resolveLine(id, lang, params)?.text ?? id;
}

const AVATAR = {
  idle: require('../../assets/avatar/idle.png'),
  speaking: require('../../assets/avatar/speaking.png'),
  listening: require('../../assets/avatar/listening.png'),
  thinking: require('../../assets/avatar/thinking.png'),
  welcoming: require('../../assets/avatar/welcoming.png'),
  happy: require('../../assets/avatar/happy.png'),
  supportive: require('../../assets/avatar/supportive.png'),
} as const;
export type Mood = keyof typeof AVATAR;

/** Every screen: cream background, safe area, DEMO badge, optional back button & progress dots. Long-press the badge for /debug. */
export function Screen({ children, footer, progress, onBack, backLabel }: {
  children: ReactNode; footer?: ReactNode; progress?: { done: number; total: number }; onBack?: () => void; backLabel?: string;
}) {
  const font = scriptFontStyle(useLang());
  const label = backLabel ?? 'Back';
  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.topBar}>
        {onBack ? (
          <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={label} hitSlop={12}
            style={({ pressed }) => [s.back, pressed && { opacity: 0.7 }]}>
            <Text style={[s.backText, font]}>‹ {label}</Text>
          </Pressable>
        ) : progress ? <Dots {...progress} /> : <View />}
        {onBack && progress ? <Dots {...progress} /> : null}
        {env.demoMode || env.debugTools ? (
          <Pressable onLongPress={() => router.push('/debug')} delayLongPress={1200} style={s.demoBadge} accessibilityLabel="Demo mode">
            <Text style={s.demoText}>{env.demoMode ? 'DEMO' : 'DEBUG'}</Text>
          </Pressable>
        ) : null}
      </View>
      {/* The footer (Next, Send code) stays above the keyboard. */}
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        {footer ? <View style={s.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Dots({ done, total }: { done: number; total: number }) {
  return (
    <View style={s.dots} accessibilityLabel={`${done} of ${total}`}>
      {Array.from({ length: total }, (_, i) => <View key={i} style={[s.dot, i < done && s.dotOn]} />)}
    </View>
  );
}

/** Janani (avatar) and what she is saying. Tap the bubble to hear it again. */
export function Prompt({ text, mood = 'speaking', onReplay, small }: { text: string; mood?: Mood; onReplay?: () => void; small?: boolean }) {
  const font = scriptFontStyle(useLang());
  return (
    <View style={s.prompt}>
      <Image source={AVATAR[mood]} style={small ? s.avatarSmall : s.avatar} contentFit="contain" />
      <Pressable onPress={onReplay} style={s.bubble} accessibilityRole="button" accessibilityHint="Plays it again">
        <Text style={[s.bubbleText, font]}>{text}</Text>
        {onReplay ? <Text style={s.replay}>🔊</Text> : null}
      </Pressable>
    </View>
  );
}

/** A big answer tile: picture, label. `active` while its label is being read out. */
export function Tile({ label, icon, sub, onPress, active, selected, disabled, tone = 'plain', testID, lines = 2 }: {
  label: string; icon?: ReactNode | string; sub?: string; onPress: () => void; active?: boolean; selected?: boolean;
  disabled?: boolean; tone?: 'plain' | 'yes' | 'no' | 'danger'; testID?: string; lines?: number;
}) {
  const font = scriptFontStyle(useLang());
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={({ pressed }) => [s.tile, tone === 'yes' && s.tileYes, tone === 'no' && s.tileNo, tone === 'danger' && s.tileDanger,
        selected && s.tileSelected, active && s.tileActive, !active && disabled && { opacity: 0.72 }, pressed && s.pressed]}
    >
      {typeof icon === 'string' ? <Text style={s.tileIcon}>{icon}</Text> : icon}
      <Text style={[s.tileLabel, font]} numberOfLines={lines}>{label}</Text>
      {sub ? <Text style={[s.tileSub, font]} numberOfLines={1}>{sub}</Text> : null}
    </Pressable>
  );
}

export function Tiles({ children, columns = 2 }: { children: ReactNode; columns?: 1 | 2 | 3 }) {
  return <View style={s.tiles}>{wrap(children, columns)}</View>;
}
function wrap(children: ReactNode, columns: number) {
  const arr = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean);
  return arr.map((c, i) => <View key={i} style={{ width: `${100 / columns - (columns > 1 ? 2 : 0)}%` }}>{c}</View>);
}

export function BigButton({ label, onPress, kind = 'primary', disabled, busy, icon }: {
  label: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'quiet'; disabled?: boolean; busy?: boolean; icon?: string;
}) {
  const font = scriptFontStyle(useLang());
  const off = Boolean(disabled || busy);
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [s.btn, kind === 'secondary' && s.btnSecondary, kind === 'quiet' && s.btnQuiet,
        off && (kind === 'quiet' ? s.btnQuietDisabled : s.btnDisabled), pressed && s.pressed]}
    >
      {busy ? <ActivityIndicator color={kind === 'primary' ? colors.white : colors.navy} /> : (
        <Text style={[s.btnText, font, kind !== 'primary' && s.btnTextDark, off && s.btnTextDisabled]}>{icon ? `${icon}  ` : ''}{label}</Text>
      )}
    </Pressable>
  );
}

/** White microphone glyph drawn with Views (no icon font needed). */
function WhiteMicIcon() {
  return (
    <View style={s.micGlyph} pointerEvents="none">
      <View style={s.micHead} />
      <View style={s.micCradle} />
      <View style={s.micStem} />
      <View style={s.micBase} />
    </View>
  );
}

/**
 * The mic: orange circle, white mic. It opens by itself after a question (AGENTS.md rule 6);
 * tapping is only a fallback. While listening, an orange shadow expands and contracts around it.
 */
export function MicButton({ phase, level, onPress, label }: { phase: MicPhase | 'thinking'; level?: number; onPress: () => void; label: string }) {
  const font = scriptFontStyle(useLang());
  const listening = phase === 'listening';
  const voice = listening ? Math.max(0, Math.min(1, ((level ?? -60) + 60) / 45)) : 0;
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (listening) pulse.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.ease) }), -1, true);
    else { cancelAnimation(pulse); pulse.value = withTiming(0, { duration: 200 }); }
  }, [listening, pulse]);
  const halo = useAnimatedStyle(() => ({
    opacity: listening ? 0.45 - pulse.value * 0.3 : 0,
    transform: [{ scale: 1 + pulse.value * 0.4 + voice * 0.15 }],
  }));
  const halo2 = useAnimatedStyle(() => ({
    opacity: listening ? 0.25 - pulse.value * 0.2 : 0,
    transform: [{ scale: 1.1 + pulse.value * 0.6 + voice * 0.2 }],
  }));
  return (
    <View style={s.micWrap}>
      <Animated.View style={[s.micRing, halo2]} />
      <Animated.View style={[s.micRing, halo]} />
      <Pressable
        onPress={onPress}
        disabled={phase === 'thinking' || phase === 'starting'}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [s.mic, listening && s.micOn, pressed && s.pressed]}
      >
        {phase === 'thinking' || phase === 'starting' ? <ActivityIndicator color={colors.white} size="large" /> : <WhiteMicIcon />}
      </Pressable>
      <Text style={[s.micLabel, font]}>{label}</Text>
    </View>
  );
}

/**
 * Our fields hold names, places and numbers: the keyboard must not "fix" them
 * (iOS autocorrect rewrites Indian names, and can swallow the last letter when Return follows fast).
 */
export function Field(props: TextInputProps & { big?: boolean }) {
  const font = scriptFontStyle(useLang());
  return <TextInput placeholderTextColor={colors.textFaint} autoCorrect={false} spellCheck={false} {...props} style={[s.field, font, props.big && s.fieldBig, props.style]} />;
}

export function Heard({ text }: { text: string }) {
  const font = scriptFontStyle(useLang());
  return <Text style={[s.heard, font]}>“{text}”</Text>;
}

export function Centered({ children }: { children: ReactNode }) {
  return <View style={s.centered}>{children}</View>;
}

/**
 * A visible error/status toast, shown alongside spoken feedback (low-literacy users still see
 * that something happened). Mount <Toaster/> once per screen; call toast(message) from anywhere.
 */
let toastFn: ((msg: string) => void) | null = null;
export function toast(message: string): void {
  toastFn?.(message);
}
export function Toaster() {
  const font = scriptFontStyle(useLang());
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    toastFn = (m: string) => {
      setMsg(m);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setMsg(null), 4000);
    };
    return () => { toastFn = null; if (timer.current) clearTimeout(timer.current); };
  }, []);
  if (!msg) return null;
  return (
    <View style={s.toastWrap} pointerEvents="box-none">
      <Pressable style={s.toast} onPress={() => setMsg(null)} accessibilityRole="alert" accessibilityLabel={msg}>
        <Text style={s.toastIcon}>⚠️</Text>
        <Text style={[s.toastText, font]}>{msg}</Text>
      </Pressable>
    </View>
  );
}

export const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  flex: { flex: 1 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.lg, minHeight: 32 },
  back: { paddingVertical: 4, paddingRight: 4 },
  backText: { fontSize: 17, fontWeight: '700', color: colors.navy },
  body: { padding: space.lg, paddingTop: space.sm, gap: space.lg, flexGrow: 1 },
  footer: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.sm },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.sandDeep },
  dotOn: { backgroundColor: colors.saffron },
  demoBadge: { backgroundColor: colors.amberLight, borderColor: colors.amberBorder, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 2 },
  demoText: { ...typography.meta, color: colors.amberText, fontWeight: '700' },
  prompt: { flexDirection: 'column', alignItems: 'center', gap: space.sm },
  avatar: { width: 100, height: 120 },
  avatarSmall: { width: 72, height: 86 },
  bubble: { width: '100%', backgroundColor: colors.white, borderRadius: radius.card, padding: space.lg, gap: space.xs, ...shadow.card },
  bubbleText: { ...typography.caption, color: colors.navy, lineHeight: 27 },
  replay: { alignSelf: 'flex-end', fontSize: 18 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.md },
  tile: {
    minHeight: 96, borderRadius: radius.tile, backgroundColor: colors.white, padding: space.md, alignItems: 'center', justifyContent: 'center',
    gap: space.xs, borderWidth: 3, borderColor: 'transparent', ...shadow.card,
  },
  tileYes: { backgroundColor: colors.greenLight },
  tileNo: { backgroundColor: colors.redLighter },
  // Danger sign: white fill + 2px clear red border, so it stays visible on the pink danger card in sunlight.
  tileDanger: { backgroundColor: colors.white, borderWidth: 2, borderColor: colors.red },
  // SELECTED (her choice): green ring. ACTIVE-SPEECH (its label being read): saffron/amber.
  tileSelected: { borderColor: colors.greenRing, backgroundColor: colors.greenLight },
  tileActive: { borderColor: colors.saffron, backgroundColor: colors.amberLight },
  tileIcon: { fontSize: 34 },
  tileLabel: { ...typography.button, fontSize: 18, color: colors.navy, textAlign: 'center' },
  tileSub: { ...typography.meta, color: colors.textMuted },
  pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
  btn: { minHeight: touch.min, borderRadius: radius.pill, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, ...shadow.primary },
  btnSecondary: { backgroundColor: colors.white, borderWidth: 2, borderColor: colors.navy, shadowOpacity: 0, elevation: 0 },
  btnQuiet: { backgroundColor: 'transparent', shadowOpacity: 0, elevation: 0, minHeight: 44 },
  btnDisabled: { backgroundColor: colors.disabledBg, borderColor: colors.disabledBg, shadowOpacity: 0, elevation: 0 },
  btnQuietDisabled: { backgroundColor: 'transparent', shadowOpacity: 0, elevation: 0 },
  btnText: { ...typography.button, color: colors.white },
  btnTextDark: { color: colors.navy },
  btnTextDisabled: { color: colors.disabledText },
  micWrap: { alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingVertical: space.sm },
  micRing: { position: 'absolute', top: space.sm, width: touch.mic, height: touch.mic, borderRadius: touch.mic / 2, backgroundColor: colors.saffron },
  mic: { width: touch.mic, height: touch.mic, borderRadius: touch.mic / 2, backgroundColor: colors.saffron, alignItems: 'center', justifyContent: 'center', ...shadow.primary, shadowColor: colors.saffron },
  micOn: { backgroundColor: colors.saffron },
  micGlyph: { width: 30, height: 40, alignItems: 'center' },
  micHead: { width: 16, height: 24, borderRadius: 8, backgroundColor: colors.white },
  micCradle: { position: 'absolute', top: 10, width: 26, height: 20, borderBottomLeftRadius: 13, borderBottomRightRadius: 13, borderWidth: 3, borderTopWidth: 0, borderColor: colors.white },
  micStem: { marginTop: 6, width: 3, height: 6, backgroundColor: colors.white },
  micBase: { width: 16, height: 3, borderRadius: 2, backgroundColor: colors.white },
  micLabel: { ...typography.meta, color: colors.textMuted },
  field: { minHeight: touch.min, borderRadius: radius.pill, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.sandDeep, paddingHorizontal: space.lg, ...typography.caption, color: colors.navy },
  fieldBig: { fontSize: 28, letterSpacing: 2, textAlign: 'center' },
  heard: { ...typography.body, color: colors.textMuted, fontStyle: 'italic', textAlign: 'center' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl },
  toastWrap: { position: 'absolute', left: space.lg, right: space.lg, bottom: space.xl, alignItems: 'center' },
  toast: { flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: 520, backgroundColor: colors.redFilled, borderRadius: radius.card, paddingVertical: space.md, paddingHorizontal: space.lg, ...shadow.card },
  toastIcon: { fontSize: 20 },
  toastText: { ...typography.button, color: colors.white, flexShrink: 1 },
});
