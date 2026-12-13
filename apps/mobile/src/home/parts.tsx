import { colors, radius, shadow, space, touch, typography, weekLineId, type HomeBundle, type LangCode, type NextThing } from '@janani/shared';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { lineText } from '@/ui/kit';
import { say, type Line } from '@/voice/player';

/** "12 December" in her language (the phone's own month names). */
export function spokenDate(iso: string, lang: LangCode): string {
  const d = new Date(`${iso}T00:00:00`);
  try {
    return d.toLocaleDateString(`${lang}-IN`, { day: 'numeric', month: 'long' });
  } catch {
    return iso;
  }
}

/** The one line Janani says to reassure her that her ASHA has been notified. */
export function ashaNotifiedLine(b: HomeBundle): Line {
  const name = b.asha?.name?.trim();
  return name ? { id: 'home.ashaNotified.named', params: { name } } : { id: 'home.ashaNotified' };
}

/** The one line Janani says for the next thing to do. */
export function nextLine(n: NextThing, b: HomeBundle, lang: LangCode): Line {
  if (n.kind === 'checkup') {
    const place = n.checkup.facilityName ?? b.facility?.name ?? lineText('office.phc', lang);
    // Past its date (even inside the ± window of a rough due date): "it's due, go this week".
    if (n.overdue || n.inDays < 0) return { id: 'home.next.overdue', params: { place } };
    if (n.inDays === 0) return { id: 'home.next.today', params: { place } };
    return { id: 'home.next.checkup', params: { date: spokenDate(n.checkup.dueDate, lang), place } };
  }
  if (n.kind === 'plan') return { id: 'home.next.plan' };
  if (n.kind === 'scheme') return { id: 'home.next.scheme' };
  return { id: weekLineId(n.week) };
}

export function Card({ children, tone = 'plain', onPress }: { children: ReactNode; tone?: 'plain' | 'warm' | 'alert'; onPress?: () => void }) {
  const style = [p.card, tone === 'warm' && p.cardWarm, tone === 'alert' && p.cardAlert];
  if (!onPress) return <View style={style}>{children}</View>;
  return <Pressable onPress={onPress} style={({ pressed }) => [...style, pressed && { opacity: 0.85 }]}>{children}</Pressable>;
}

/** Section title: tap it to hear it (she may not read). */
export function Section({ id, lang, right }: { id: string; lang: LangCode; right?: ReactNode }) {
  return (
    <View style={p.sectionRow}>
      <Pressable onPress={() => void say(id, lang)} accessibilityRole="header" hitSlop={8}>
        <Text style={p.section}>{lineText(id, lang)}</Text>
      </Pressable>
      {right}
    </View>
  );
}

export function Chip({ label, tone = 'plain' }: { label: string; tone?: 'plain' | 'good' | 'warn' | 'bad' | 'info' }) {
  return (
    <View style={[p.chip, tone === 'good' && p.chipGood, tone === 'warn' && p.chipWarn, tone === 'bad' && p.chipBad, tone === 'info' && p.chipInfo]}>
      <Text style={[p.chipText, tone === 'good' && { color: colors.greenText }, tone === 'warn' && { color: colors.amberText }, tone === 'bad' && { color: colors.redText }]}>{label}</Text>
    </View>
  );
}

/** `big` makes it a full ≥56px touch target with a larger label (emergency / Call-ASHA buttons). */
export function SmallButton({ label, onPress, kind = 'plain', icon, big, danger }: { label: string; onPress: () => void; kind?: 'plain' | 'go'; icon?: string; big?: boolean; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6}
      style={({ pressed }) => [p.small, kind === 'go' && p.smallGo, big && p.smallBig, danger && p.smallDanger, pressed && { opacity: 0.8 }]}>
      <Text style={[p.smallText, (kind === 'go' || danger) && { color: colors.white }, big && p.smallTextBig]}>{icon ? `${icon} ` : ''}{label}</Text>
    </Pressable>
  );
}

// Avoid glyphs that tofu on Android 8-10 (🪪 ID-card, 🟨 yellow-square): use widely-rendered ones.
export const DOC_ICON: Record<string, string> = {
  aadhaar: '🆔', bank_passbook: '🏦', mcp_card: '📗', rch_number: '🔢', bpl_card: '📋', ration_card: '🧾', caste_certificate: '📜',
  birth_certificate: '📄', discharge_slip: '🏥', photo: '🖼️', pmjay_card: '💳', mobile_number: '📱',
};
export const OFFICE_ICON: Record<string, string> = {
  asha: '👩‍⚕️', anganwadi: '🏠', sub_centre: '🏘️', phc: '🏥', chc: '🏥', district_hospital: '🏨', block_office: '🏢', online: '📱',
};

export const p = StyleSheet.create({
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: space.lg, gap: space.sm, ...shadow.card },
  cardWarm: { backgroundColor: colors.amberLight, borderWidth: 1, borderColor: colors.amberBorder },
  cardAlert: { backgroundColor: colors.redLighter, borderWidth: 1, borderColor: colors.redLight },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.sm },
  section: { ...typography.caption, color: colors.navy },
  title: { ...typography.h2, color: colors.navy },
  body: { ...typography.body, color: colors.text, lineHeight: 22 },
  meta: { ...typography.meta, color: colors.textMuted },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.sand, alignSelf: 'flex-start' },
  chipGood: { backgroundColor: colors.greenLight },
  chipWarn: { backgroundColor: colors.amberLight },
  chipBad: { backgroundColor: colors.redLight },
  chipInfo: { backgroundColor: '#E6EBFA' },
  chipText: { ...typography.meta, fontWeight: '700', color: colors.navy },
  small: { minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: colors.sand, justifyContent: 'center', alignItems: 'center' },
  smallGo: { backgroundColor: colors.green },
  smallBig: { minHeight: touch.min, paddingHorizontal: space.lg, flexGrow: 1 },
  smallDanger: { backgroundColor: colors.redFilled },
  smallText: { ...typography.button, fontSize: 15, color: colors.navy },
  smallTextBig: { fontSize: 17 },
  icon: { fontSize: 26 },
});
