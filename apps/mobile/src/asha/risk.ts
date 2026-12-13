import { colors, t, type LangCode, type TranslationKey } from '@janani/shared';

import type { AshaMotherSummary } from '@/lib/api';

export type RiskLevel = 'red' | 'amber' | 'green';

export type RiskInfo = {
  level: RiskLevel;
  reasons: string[];
};

const DANGER_KEY: Record<string, TranslationKey> = {
  swelling: 'asha.dash.swelling',
  headache: 'asha.dash.headache',
  movement: 'asha.dash.movement',
  reduced_movement: 'asha.dash.movement',
  fever: 'asha.dash.fever',
  bleeding: 'asha.dash.bleeding',
  fits: 'asha.dash.fits',
  labour: 'asha.dash.labour',
  pre_eclampsia: 'asha.dash.preEclampsia',
};

export function dangerSignLabel(sign: string, lang: LangCode): string {
  const key = DANGER_KEY[sign];
  return key ? t(key, undefined, lang) : sign.replace(/_/g, ' ');
}

export function daysUntil(isoDate: string | null | undefined, now = new Date()): number | null {
  if (!isoDate) return null;
  const target = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(target)) return null;
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((target - todayUtc) / 86_400_000);
}

export function daysSince(iso: string | null | undefined, now = new Date()): number | null {
  if (!iso) return null;
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return null;
  return Math.max(0, Math.floor((now.getTime() - ts) / 86_400_000));
}

export function classifyRisk(m: AshaMotherSummary, lang: LangCode): RiskInfo {
  if (m.hasActiveSos) {
    const extra = m.dangerSigns.map((s) => dangerSignLabel(s, lang));
    return { level: 'red', reasons: [t('asha.dash.sosNow', undefined, lang), ...extra] };
  }
  if (m.dangerSigns.length > 0) {
    return { level: 'red', reasons: m.dangerSigns.map((s) => dangerSignLabel(s, lang)) };
  }
  const reasons: string[] = [];
  if (m.hasOverdueCheckup) reasons.push(t('asha.dash.rOverdue', undefined, lang));
  if (m.rchStatus === 'none') reasons.push(t('asha.dash.rNoRch', undefined, lang));
  if (m.age !== null && (m.age < 18 || m.age > 35)) reasons.push(t('asha.dash.rAge', undefined, lang));
  if ((m.month ?? 0) >= 8 && m.planCount < 5) reasons.push(t('asha.dash.rPlan', undefined, lang));
  if (reasons.length > 0) return { level: 'amber', reasons };
  return { level: 'green', reasons: [t('asha.dash.allWell', undefined, lang)] };
}

const RISK_ORDER: Record<RiskLevel, number> = { red: 0, amber: 1, green: 2 };

export function sortMothers(list: AshaMotherSummary[], lang: LangCode): AshaMotherSummary[] {
  return [...list].sort((a, b) => {
    if (a.hasActiveSos !== b.hasActiveSos) return a.hasActiveSos ? -1 : 1;
    const ra = RISK_ORDER[classifyRisk(a, lang).level];
    const rb = RISK_ORDER[classifyRisk(b, lang).level];
    if (ra !== rb) return ra - rb;
    const da = daysUntil(a.edd) ?? 9999;
    const db = daysUntil(b.edd) ?? 9999;
    return da - db;
  });
}

export const RISK_PALETTE: Record<RiskLevel, { accent: string; chipBg: string; chipText: string }> = {
  red: { accent: colors.red, chipBg: colors.redLight, chipText: colors.redText },
  amber: { accent: colors.saffron, chipBg: colors.amberLight, chipText: colors.amberText },
  green: { accent: colors.green, chipBg: colors.greenLight, chipText: colors.greenText },
};

const LOCALE_FOR: Record<LangCode, string> = {
  en: 'en-IN',
  ta: 'ta-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
  kn: 'kn-IN',
};

export function formatShortDate(iso: string | null | undefined, lang: LangCode): string {
  if (!iso) return t('asha.dash.notShared', undefined, lang);
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleDateString(LOCALE_FOR[lang], { day: 'numeric', month: 'short' });
  } catch {
    return iso.slice(0, 10);
  }
}

export function formatHeaderDate(lang: LangCode, now = new Date()): string {
  try {
    return now.toLocaleDateString(LOCALE_FOR[lang], { weekday: 'long', day: 'numeric', month: 'long' });
  } catch {
    return now.toDateString();
  }
}

export function formatRelativeTime(iso: string, lang: LangCode): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return t('asha.ago.now', undefined, lang);
  if (mins < 60) return t('asha.ago.min', { n: mins }, lang);
  if (mins < 1440) return t('asha.ago.hr', { n: Math.round(mins / 60) }, lang);
  return t('asha.ago.day', { n: Math.round(mins / 1440) }, lang);
}
