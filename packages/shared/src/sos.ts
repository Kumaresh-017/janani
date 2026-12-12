import { LINES, resolveLine } from './content/lines';
import type { LangCode } from './langs';
import { DANGER_CATEGORIES, type DangerCategory } from './safety/rules';

/**
 * SOS (docs/user-flows.md §3). Shared by the app (countdown, Help is coming), the API
 * (fan-out, escalation, /loc page) and tests. No LLM anywhere in this path.
 */
export const SOS_CATEGORIES = DANGER_CATEGORIES;
export type SosCategory = DangerCategory;

export const SOS_ICON: Record<SosCategory, string> = {
  bleeding: '🩸',
  labour: '🤰',
  fits: '⚡',
  reduced_movement: '👶',
  pre_eclampsia: '🤕',
  other: '🆘',
};

export function isSosCategory(x: unknown): x is SosCategory {
  return typeof x === 'string' && (SOS_CATEGORIES as readonly string[]).includes(x);
}

export type SosStatus = 'active' | 'acked' | 'resolved';
export type SosOutcome = 'reached_facility' | 'resolved_at_home' | 'referred' | 'false_alarm' | 'other';

/** Who a channel reached. */
export type SosTarget = 'asha' | 'contact' | 'phc' | 'mother';

/**
 * One delivery attempt, stored in sos_events.channels under a key such as
 * `push.asha`, `sms.asha`, `sms.contact.1`, `call.asha`, `call.asha.2`, `sim_sms`.
 * status: sent / queued / ringing / completed / delivered / failed / no-answer / busy /
 * skipped_unverified / not_configured / no_device / no_number.
 */
export type ChannelState = { status: string; at: string; to: SosTarget; name?: string; sid?: string; step?: number };
export type SosChannels = Record<string, ChannelState>;

const REACHED = new Set(['sent', 'queued', 'ringing', 'in-progress', 'completed', 'delivered', 'answered']);
export const channelReached = (c: ChannelState | undefined) => !!c && REACHED.has(c.status);

/** What the mother's "Help is coming" screen ticks off. */
export type SosTicks = { ashaTold: boolean; familyTold: boolean; ashaComing: boolean };

export function sosTicks(channels: SosChannels, status: SosStatus): SosTicks {
  const all = Object.values(channels);
  return {
    ashaTold: all.some((c) => c.to === 'asha' && channelReached(c)),
    familyTold: all.some((c) => (c.to === 'contact' && channelReached(c)) || (c.to === 'mother' && c.status === 'sent')),
    ashaComing: status === 'acked' || status === 'resolved',
  };
}

/** The SOS as the mother's phone and the ASHA app see it (GET /sos/:id). */
export type SosView = {
  id: string;
  status: SosStatus;
  category: SosCategory;
  createdAt: string;
  ackedAt: string | null;
  resolvedAt: string | null;
  outcome: SosOutcome | null;
  asha: { name: string; phone: string } | null;
  channels: SosChannels;
  ticks: SosTicks;
};

/** First-aid lines for a category, in order (aid.<cat>.1 …). Pre-approved, never generated. */
export function aidLineIds(cat: SosCategory): string[] {
  return Object.keys(LINES)
    .filter((k) => k.startsWith(`aid.${cat}.`))
    .sort((a, b) => Number(a.split('.').pop()) - Number(b.split('.').pop()));
}

/** Short name of the sign in a language ("Bleeding", "ரத்தம் போகுது"). */
export function signText(cat: SosCategory, lang: LangCode): string {
  return resolveLine(`sos.cat.${cat}`, lang)?.text ?? cat;
}

/** Seconds of the spoken countdown before help is sent on its own. */
export const SOS_COUNTDOWN_SECONDS = 5;
