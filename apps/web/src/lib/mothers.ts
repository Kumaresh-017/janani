import type { Plan } from '../birthplan/flow';
import { confirmedCount, emptyPlan } from '../birthplan/flow';
import { getItem, removeItem, setItem } from './storage';

export type MotherFlags = {
  urgent: boolean; sos: boolean; needsVisit: boolean;
  rchMissing: boolean; noTransport: boolean;
  askedMedical: boolean; planNeedsReview: boolean;
};

/** Why a mother is urgent, and when it happened. Shown on the ASHA dashboard. */
export type MotherAlert = {
  kind: 'danger' | 'sos' | 'selfHarm';
  /** The mother's own words that matched a safety rule (not set for a plain SOS press). */
  text?: string;
  at: string;
  acknowledgedAt?: string;
};

export type MotherRecord = {
  id: string; name: string; village: string; phone?: string; rchNumber?: string;
  companionName?: string; companionPhone?: string;
  weeksPregnant: number | null; plan: Plan;
  flags: MotherFlags; updatedAt: string; thisDevice?: boolean;
  alert?: MotherAlert;
  location?: { lat: number; lon: number };
};

function flags(overrides: Partial<MotherFlags> = {}): MotherFlags {
  return { urgent: false, sos: false, needsVisit: false, rchMissing: false, noTransport: false, askedMedical: false, planNeedsReview: false, ...overrides };
}

function plan(items: Partial<Record<string, string>>): Plan {
  const p = emptyPlan();
  for (const [k, v] of Object.entries(items)) {
    if (v && k in p) (p as Record<string, unknown>)[k] = { status: 'confirmed', value: v };
  }
  return p;
}

export const SEED_MOTHERS: MotherRecord[] = [
  { id: 'seed-1', name: 'Sunita Devi', village: 'Rampur', weeksPregnant: 31, plan: plan({ transport: 'Auto rickshaw', companion: 'Monu (husband)' }), flags: flags({ rchMissing: true }), updatedAt: new Date(Date.now() - 86400000).toISOString() },
  { id: 'seed-2', name: 'Pooja Sharma', village: 'Barabanki', weeksPregnant: 36, plan: plan({ transport: 'Neighbour Ramesh', companion: 'Mother', money: 'JSY scheme', hospital: 'CHC Barabanki' }), flags: flags({ urgent: true, noTransport: true }), alert: { kind: 'danger', text: 'my face and feet are swollen', at: new Date(Date.now() - 3 * 3600000).toISOString() }, updatedAt: new Date(Date.now() - 3600000).toISOString() },
  { id: 'seed-3', name: 'Lakshmi Patel', village: 'Fatehpur', weeksPregnant: 20, plan: plan({ hospital: 'District hospital' }), flags: flags({ rchMissing: true, needsVisit: true }), updatedAt: new Date(Date.now() - 172800000).toISOString() },
  { id: 'seed-4', name: 'Anjali Verma', village: 'Sitapur', weeksPregnant: 38, plan: plan({ transport: 'Husband\'s motorcycle', companion: 'Sister Meena', money: 'Fixed deposit', hospital: 'PHC Sitapur', bloodDonor: 'Brother Rakesh' }), flags: flags({ sos: true, urgent: true }), alert: { kind: 'sos', at: new Date(Date.now() - 12 * 60000).toISOString() }, updatedAt: new Date().toISOString() },
  { id: 'seed-5', name: 'Meena Kumari', village: 'Lucknow', weeksPregnant: 14, plan: plan({ companion: 'Mother-in-law' }), flags: flags({ needsVisit: true, askedMedical: true }), updatedAt: new Date(Date.now() - 259200000).toISOString() },
];

const DEVICE_KEY = 'janani_device_mother';

export function loadDeviceMother(): MotherRecord | null {
  return getItem<MotherRecord>(DEVICE_KEY);
}

export function saveDeviceMother(m: MotherRecord): void {
  setItem(DEVICE_KEY, { ...m, thisDevice: true, updatedAt: new Date().toISOString() });
}

export function clearDeviceMother(): void {
  removeItem(DEVICE_KEY);
  removeItem(ACK_KEY);
}

export function raiseSos(m: MotherRecord, location?: { lat: number; lon: number }): MotherRecord {
  const updated: MotherRecord = {
    ...m,
    flags: { ...m.flags, sos: true, urgent: true },
    alert: { kind: 'sos', at: new Date().toISOString() },
    location: location ?? m.location,
  };
  saveDeviceMother(updated);
  return updated;
}

/** Record a safety-rule match (danger sign or self-harm words) on the mother. */
export function withAlert(m: MotherRecord, kind: 'danger' | 'selfHarm', text: string): MotherRecord {
  return {
    ...m,
    flags: { ...m.flags, urgent: true, needsVisit: m.flags.needsVisit || kind === 'selfHarm' },
    alert: { kind, text: text.trim().slice(0, 80), at: new Date().toISOString() },
  };
}

const ACK_KEY = 'janani_acknowledged';

/** The ASHA marks an alert as seen. Kept per mother id so it works for seed mothers too. */
export function acknowledgeAlert(id: string): void {
  const acked = getItem<Record<string, string>>(ACK_KEY) ?? {};
  acked[id] = new Date().toISOString();
  setItem(ACK_KEY, acked);
}

function applyAck(m: MotherRecord, acked: Record<string, string>): MotherRecord {
  const at = acked[m.id];
  if (!m.alert || !at || at < m.alert.at) return m;
  return { ...m, alert: { ...m.alert, acknowledgedAt: at } };
}

function priority(m: MotherRecord): number {
  const open = m.alert && !m.alert.acknowledgedAt;
  if (open && m.flags.sos) return 0;
  if (open) return 1;
  if (m.flags.sos || m.flags.urgent) return 2;
  return 3;
}

/** SOS first, then other open alerts (newest first), then seen alerts, then by weeks. */
export function allMothers(): MotherRecord[] {
  const device = loadDeviceMother();
  const acked = getItem<Record<string, string>>(ACK_KEY) ?? {};
  const all = (device ? [...SEED_MOTHERS, device] : [...SEED_MOTHERS]).map((m) => applyAck(m, acked));
  return all.sort((a, b) => {
    const pa = priority(a), pb = priority(b);
    if (pa !== pb) return pa - pb;
    if (a.alert && b.alert) return b.alert.at.localeCompare(a.alert.at);
    return (b.weeksPregnant ?? 0) - (a.weeksPregnant ?? 0);
  });
}

export function planProgress(m: MotherRecord): number {
  return confirmedCount(m.plan);
}
