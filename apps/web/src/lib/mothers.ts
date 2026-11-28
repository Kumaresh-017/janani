import type { Plan } from '../birthplan/flow';
import { confirmedCount, emptyPlan } from '../birthplan/flow';
import { getItem, removeItem, setItem } from './storage';

export type MotherFlags = {
  urgent: boolean; sos: boolean; needsVisit: boolean;
  rchMissing: boolean; noTransport: boolean;
  askedMedical: boolean; planNeedsReview: boolean;
};

export type MotherRecord = {
  id: string; name: string; village: string; phone?: string; rchNumber?: string;
  weeksPregnant: number | null; plan: Plan;
  flags: MotherFlags; updatedAt: string; thisDevice?: boolean;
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
  { id: 'seed-2', name: 'Pooja Sharma', village: 'Barabanki', weeksPregnant: 36, plan: plan({ transport: 'Neighbour Ramesh', companion: 'Mother', money: 'JSY scheme', hospital: 'CHC Barabanki' }), flags: flags({ urgent: true, noTransport: true }), updatedAt: new Date(Date.now() - 3600000).toISOString() },
  { id: 'seed-3', name: 'Lakshmi Patel', village: 'Fatehpur', weeksPregnant: 20, plan: plan({ hospital: 'District hospital' }), flags: flags({ rchMissing: true, needsVisit: true }), updatedAt: new Date(Date.now() - 172800000).toISOString() },
  { id: 'seed-4', name: 'Anjali Verma', village: 'Sitapur', weeksPregnant: 38, plan: plan({ transport: 'Husband\'s motorcycle', companion: 'Sister Meena', money: 'Fixed deposit', hospital: 'PHC Sitapur', bloodDonor: 'Brother Rakesh' }), flags: flags({ sos: true, urgent: true }), updatedAt: new Date().toISOString() },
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
}

export function raiseSos(m: MotherRecord): MotherRecord {
  const updated = { ...m, flags: { ...m.flags, sos: true, urgent: true } };
  saveDeviceMother(updated);
  return updated;
}

export function allMothers(): MotherRecord[] {
  const device = loadDeviceMother();
  const all = device ? [...SEED_MOTHERS, device] : [...SEED_MOTHERS];
  return all.sort((a, b) => {
    if (a.flags.sos !== b.flags.sos) return a.flags.sos ? -1 : 1;
    if (a.flags.urgent !== b.flags.urgent) return a.flags.urgent ? -1 : 1;
    return (b.weeksPregnant ?? 0) - (a.weeksPregnant ?? 0);
  });
}

export function planProgress(m: MotherRecord): number {
  return confirmedCount(m.plan);
}
