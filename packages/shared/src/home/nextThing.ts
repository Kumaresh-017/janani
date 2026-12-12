import { addDays, diffDays, type IsoDate } from '../dates';
import type { DocumentId, OfficeKind } from '../schemes/engine';

/**
 * Home shows exactly ONE "next thing to do" (user-flows.md §2). Order:
 *   1. an overdue check-up
 *   2. a check-up within 3 days
 *   3. a missing birth-plan item
 *   4. a scheme step (eligible, not yet applied)
 *   5. this week's tip
 */
export type CheckupKind = 'ANC1' | 'ANC2' | 'ANC3' | 'ANC4' | 'PMSMA' | 'USG' | 'TT' | 'LAB';
export type Checkup = { id: string; kind: CheckupKind; dueDate: IsoDate; doneAt: IsoDate | null; facilityName?: string };
export type PlanItem = 'transport' | 'companion' | 'money' | 'hospital' | 'bloodDonor';
export const PLAN_ORDER: readonly PlanItem[] = ['transport', 'companion', 'money', 'hospital', 'bloodDonor'];
export type PlanStatus = Record<PlanItem, 'missing' | 'pending' | 'confirmed'>;
export type SchemeStep = { schemeId: string; status: 'eligible' | 'maybe' | 'applied' | 'received'; step: string; documents: DocumentId[]; office: OfficeKind; amount?: number };

export type NextThing =
  | { kind: 'checkup'; overdue: boolean; checkup: Checkup; inDays: number }
  | { kind: 'plan'; item: PlanItem }
  | { kind: 'scheme'; step: SchemeStep }
  | { kind: 'tip'; week: number };

export function nextThing(input: {
  today: IsoDate;
  weeksPregnant: number;
  checkups: readonly Checkup[];
  plan: PlanStatus;
  schemeSteps: readonly SchemeStep[];
  /** ± days while the due date is unverified */
  windowDays?: number;
}): NextThing {
  const { today, checkups } = input;
  const window = input.windowDays ?? 0;
  const open = checkups.filter((c) => !c.doneAt).sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const overdue = open.find((c) => diffDays(today, addDays(c.dueDate, window)) > 0);
  if (overdue) return { kind: 'checkup', overdue: true, checkup: overdue, inDays: diffDays(overdue.dueDate, today) };

  const soon = open.find((c) => {
    const d = diffDays(c.dueDate, today);
    // inside the unverified-date window counts as "now", not overdue yet
    return d >= -window && d <= 3;
  });
  if (soon) return { kind: 'checkup', overdue: false, checkup: soon, inDays: diffDays(soon.dueDate, today) };

  const missing = PLAN_ORDER.find((i) => input.plan[i] === 'missing');
  if (missing) return { kind: 'plan', item: missing };

  const scheme = input.schemeSteps.find((s) => s.status === 'eligible');
  if (scheme) return { kind: 'scheme', step: scheme };

  return { kind: 'tip', week: input.weeksPregnant };
}

/** PMSMA: free check-up on the 9th of every month (2nd and 3rd trimester). Next date on or after today. */
export function nextPmsmaDate(today: IsoDate): IsoDate {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  if (d <= 9) return `${y}-${String(m).padStart(2, '0')}-09`;
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return `${ny}-${String(nm).padStart(2, '0')}-09`;
}
