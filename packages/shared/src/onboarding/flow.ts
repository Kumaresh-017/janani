import {
  addDays, eddFromLmp, eddFromMonths, eddFromSigns, lmpFromMonthAnswer, type EddSource, type IsoDate, type MonthPart,
} from '../dates';

/**
 * Day-1 registration (docs/user-flows.md §1): at most 8 questions, one per screen.
 * Door A (her ASHA added her): only what is missing. Door B (new number): everything.
 * The same order drives the app and is checked by tests; the server stores each answer as it comes.
 */
export type OnbStep =
  | 'doorA' // "Are you Lakshmi from Melur? Selvi akka added you."
  | 'name'
  | 'months' // 1–9 tiles, or "don't know" → date ladder
  | 'lmpMonth' | 'lmpPart' // ladder step 2
  | 'moving' | 'belly' // ladder step 4
  | 'first'
  | 'place' // "Are you in {village}?" (from GPS) or which village
  | 'landmark' // a voice clip, not transcribed
  | 'asha' // photo cards of ASHAs nearby
  | 'contact'
  | 'card' // MCP / Mamta card photo
  | 'shared'
  | 'done';

export type Door = 'A' | 'B';

/** What is known so far: from the ASHA's record (Door A) plus her answers. */
export type OnbState = {
  door: Door;
  /** Door A: she confirmed it is her (false = "not me": becomes Door B). */
  confirmed?: boolean;
  name?: string | null;
  /** A due date is already known (the ASHA entered it from the card). */
  hasEdd?: boolean;
  months?: number | 'unknown';
  lmp?: { month: number; part?: MonthPart } | 'unknown';
  moving?: boolean | null;
  belly?: boolean | null;
  firstBaby?: boolean | null;
  village?: string | null;
  landmark?: 'recorded' | 'skipped';
  /** An ASHA is linked (Door A), or she picked one / said "don't know". */
  asha?: 'linked' | 'picked' | 'unknown';
  contact?: 'added' | 'skipped';
  /** The ASHA already has the card details (EDD from card, or RCH registered). */
  cardKnown?: boolean;
  card?: 'photo' | 'no' | 'unsure' | 'skipped';
  shared?: boolean;
};

const answered = (v: unknown) => v !== undefined;

/**
 * Onboarding is complete (onboarded_at is set) as soon as we know who she is and when she is due:
 * name AND (months OR a known/derivable EDD), plus the Door A "is this you?" confirmation.
 *
 * ONBOARDING REDESIGN (docs §1): the self sign-up is three zero-typing screens. Everything else
 * that the old 12–16 screen form gathered — first baby, village, landmark, ASHA, emergency contact,
 * the MCP card, shared phone — is DEFERRED to progressive cards after Home. Those step definitions
 * and their FILL/answer handling stay (the ASHA and later cards still use them); onboarding
 * completion simply no longer waits on them.
 */
export function nextStep(s: OnbState): OnbStep {
  if (s.door === 'A' && !s.confirmed) return 'doorA';
  if (!s.name) return 'name';
  if (!s.hasEdd) {
    if (!answered(s.months)) return 'months';
    if (s.months === 'unknown') {
      if (!answered(s.lmp)) return 'lmpMonth';
      if (s.lmp !== 'unknown' && !s.lmp!.part) return 'lmpPart';
      if (s.lmp === 'unknown') {
        if (!answered(s.moving)) return 'moving';
        if (!s.moving && !answered(s.belly)) return 'belly';
      }
    }
  }
  return 'done';
}

/** Questions she will be asked from here (for "a few small questions" and tests). */
export function remainingSteps(s: OnbState): OnbStep[] {
  const out: OnbStep[] = [];
  let cur = { ...s };
  for (let i = 0; i < 20; i++) {
    const step = nextStep(cur);
    if (step === 'done') break;
    out.push(step);
    cur = { ...cur, ...FILL[step] };
  }
  return out;
}

const FILL: Record<Exclude<OnbStep, 'done'>, Partial<OnbState>> = {
  doorA: { confirmed: true }, name: { name: 'x' }, months: { months: 5 }, lmpMonth: { lmp: { month: 1 } },
  lmpPart: { lmp: { month: 1, part: 'middle' } }, moving: { moving: true }, belly: { belly: true }, first: { firstBaby: true },
  place: { village: 'x' }, landmark: { landmark: 'recorded' }, asha: { asha: 'picked' }, contact: { contact: 'added' },
  card: { card: 'photo' }, shared: { shared: false },
};

/** The due date from the date ladder, best source first. Null while nothing usable is known. */
export function eddFromAnswers(s: Pick<OnbState, 'months' | 'lmp' | 'moving' | 'belly'>, today: IsoDate): { edd: IsoDate; lmp: IsoDate; source: EddSource } | null {
  if (typeof s.months === 'number') {
    const edd = eddFromMonths(s.months, today);
    return { edd, lmp: addDays(edd, -280), source: 'months' };
  }
  if (s.lmp && s.lmp !== 'unknown' && s.lmp.part) {
    const lmp = lmpFromMonthAnswer(s.lmp.month, s.lmp.part, today);
    return { edd: eddFromLmp(lmp), lmp, source: 'lmp_month' };
  }
  if (s.moving !== undefined || s.belly !== undefined) {
    const edd = eddFromSigns({ babyMoving: s.moving ?? null, bellyShowing: s.belly ?? null }, today);
    return { edd, lmp: addDays(edd, -280), source: 'estimate' };
  }
  return null;
}

/**
 * Check-ups to create for a new mother (MoHFW: ANC1 ≤12 wk, ANC2 14–26, ANC3 28–34, ANC4 36+).
 * Visits whose window has clearly passed are left for the ASHA to record, so a mother who
 * registers at 7 months doesn't open the app to two "overdue" check-ups she may have had.
 */
export const ANC_WEEK = { ANC1: 10, ANC2: 20, ANC3: 30, ANC4: 36 } as const;
export function ancPlan(lmp: IsoDate, today: IsoDate): { kind: keyof typeof ANC_WEEK; dueDate: IsoDate }[] {
  return (Object.entries(ANC_WEEK) as [keyof typeof ANC_WEEK, number][])
    .map(([kind, week]) => ({ kind, dueDate: addDays(lmp, week * 7) }))
    .filter((c) => c.dueDate >= addDays(today, -14));
}
