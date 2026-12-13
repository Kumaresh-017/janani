import { colors, radius, scriptFontStyle, space, t } from '@janani/shared';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useLang } from '@/lib/session';
import { FlaticonIcon } from '@/ui/FlaticonIcon';

/** Navigate back to the ASHA dashboard homepage (Today tab). */
export function goToAshaHome() {
  const target = { pathname: '/asha' as const, params: { home: String(Date.now()) } };
  if (router.canGoBack()) {
    router.navigate(target);
  } else {
    router.replace(target);
  }
}

/** ASHA side: dense, readable, English labels (ASHAs read; mothers listen). */
export function Section({ title, count, children, light }: { title: string; count?: number; children: ReactNode; light?: boolean }) {
  return (
    <View style={a.section}>
      <Text style={[a.h, light && { color: colors.white }]}>{title}{count != null ? `  ·  ${count}` : ''}</Text>
      {children}
    </View>
  );
}

/** Back header for ASHA sub-screens. `light` = white text/arrow on the active-red SOS background. */
export function Header({ title, light, onBack }: { title?: string; light?: boolean; onBack?: () => void }) {
  const lang = useLang();
  const font = scriptFontStyle(lang);
  const backLabel = t('asha.dash.back', undefined, lang);
  return (
    <View style={a.header}>
      <Pressable onPress={onBack ?? goToAshaHome} accessibilityRole="button" accessibilityLabel={backLabel}
        hitSlop={12} style={({ pressed }) => [a.back, pressed && { opacity: 0.7 }]}>
        <FlaticonIcon name="angle-left" size={16} color={light ? colors.white : colors.navy} />
        <Text style={[a.backText, font, light && { color: colors.white }]}>{backLabel}</Text>
      </Pressable>
      {title ? <Text style={[a.headerTitle, light && { color: colors.white }]} numberOfLines={1}>{title}</Text> : null}
    </View>
  );
}

/** Centered spinner for the first load of a screen. */
export function Loading({ light }: { light?: boolean }) {
  return (
    <View style={a.loading}>
      <ActivityIndicator size="large" color={light ? colors.white : colors.navy} />
    </View>
  );
}

export function Row({ title, sub, tone, onPress, right }: { title: string; sub?: string; tone?: 'urgent' | 'warn'; onPress?: () => void; right?: ReactNode }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [a.row, tone === 'urgent' && a.urgent, tone === 'warn' && a.warn, pressed && { opacity: 0.8 }]}>
      <View style={{ flex: 1 }}>
        <Text style={[a.title, tone === 'urgent' && { color: colors.white }]}>{title}</Text>
        {sub ? <Text style={[a.sub, tone === 'urgent' && { color: colors.white }]}>{sub}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

export function Chip({ label, onPress, on }: { label: string; onPress?: () => void; on?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [a.chip, on && a.chipOn, pressed && { opacity: 0.8 }]}>
      <Text style={[a.chipText, on && { color: colors.white }]}>{label}</Text>
    </Pressable>
  );
}

export const empty = (t: string) => <Text style={a.empty}>{t}</Text>;

export const a = StyleSheet.create({
  section: { gap: space.sm, marginBottom: space.lg },
  h: { fontSize: 18, fontWeight: '800', color: colors.navy },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, paddingRight: 4 },
  backText: { fontSize: 17, fontWeight: '700', color: colors.navy },
  headerTitle: { flex: 1, fontSize: 17, fontWeight: '700', color: colors.navy },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  row: { backgroundColor: colors.white, borderRadius: radius.tile, padding: space.md, flexDirection: 'row', alignItems: 'center', gap: space.md },
  urgent: { backgroundColor: colors.red },
  warn: { backgroundColor: colors.amberLight },
  title: { fontSize: 17, fontWeight: '700', color: colors.navy },
  sub: { fontSize: 14, color: colors.textMuted, marginTop: 2 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.pill, backgroundColor: colors.sand },
  chipOn: { backgroundColor: colors.navy },
  chipText: { fontSize: 15, fontWeight: '700', color: colors.navy },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  empty: { fontSize: 14, color: colors.textFaint },
});

export const REASON: Record<string, string> = { term: '37+ weeks', verify: 'Verify date from card' };

/** Human-readable labels for raw DB/enum keys the ASHA screens would otherwise show verbatim. */
const ALERT_LABEL: Record<string, string> = {
  sos: 'SOS', danger_sign: 'Danger sign', self_harm: 'Needs support', low_mood: 'Low mood',
  checkin_missed: 'Missed check-in', scheme: 'Scheme', paperwork: 'Paperwork',
};
export const alertLabel = (t: string) => ALERT_LABEL[t] ?? t.replace(/_/g, ' ');

const CHANNEL_LABEL: Record<string, string> = {
  asha: 'ASHA', contact: 'Family contact', phc: 'Health centre (PHC)', mother: 'Mother',
};
export const channelLabel = (k: string, to?: string) => CHANNEL_LABEL[to ?? k] ?? CHANNEL_LABEL[k] ?? (to ?? k).replace(/_/g, ' ');

const CATEGORY_LABEL: Record<string, string> = {
  bleeding: 'Bleeding', labour: 'Labour', fits: 'Fits / seizures', reduced_movement: 'Reduced baby movement',
  pre_eclampsia: 'Pre-eclampsia signs', other: 'Emergency',
};
export const categoryLabel = (c: string) => CATEGORY_LABEL[c] ?? c.replace(/_/g, ' ');

const PLAN_LABEL: Record<string, string> = {
  facility: 'Delivery facility', transport: 'Transport', companion: 'Birth companion',
  blood: 'Blood donor', savings: 'Savings', danger: 'Danger-sign plan',
};
export const planLabel = (k: string) => PLAN_LABEL[k] ?? k.replace(/_/g, ' ');
export const reason = (r: string) => REASON[r] ?? (r.startsWith('missed:') ? `Missed ${r.slice(7)}` : r.startsWith('due:') ? `${r.slice(4)} due` : r);
export const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
