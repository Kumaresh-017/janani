import { diffDays, gestation, isApproximate, reminderWindowDays, type EddSource, type Gestation, type IsoDate } from '../dates';
import { SCHEMES } from '../schemes/data';
import { eligibility, type FactName, type KnownFacts, type Scheme } from '../schemes/engine';
import { nextPmsmaDate, nextThing, PLAN_ORDER, type Checkup, type NextThing, type PlanItem, type PlanStatus, type SchemeStep } from './nextThing';

/**
 * GET /home: everything Home needs in one response. The phone keeps the last one (offline),
 * and works out the "today" parts itself (homeView) so they stay right as days pass.
 */
export type SchemeRecord = 'eligible' | 'maybe' | 'applied' | 'received' | 'not_eligible';
export type PaperKind = 'card' | 'report' | 'insurance';

export type HomeBundle = {
  v: 1;
  /** Server time it was built (ISO timestamp). */
  at: string;
  mother: {
    id: string;
    name: string | null;
    village: string | null;
    district: string | null;
    state: string | null;
    lang: string;
    edd: IsoDate | null;
    eddSource: EddSource | null;
    eddVerified: boolean;
    sharedPhone: boolean;
    status?: 'invited' | 'active' | 'verified';
    rchStatus: 'none' | 'applied' | 'registered';
    rchNumber?: string | null;
    rchType?: 'new' | 'existing' | null;
    gravida?: number | null;
    deliveredAt: string | null;
    /** Scheme facts known so far (mothers.facts plus age, gravida, live children). */
    facts: KnownFacts;
  };
  asha: { id: string; name: string; phone: string; photoUrl: string | null } | null;
  /** Her health centre (the ASHA's PHC, else the one nearest her village). */
  facility: { name: string; phone: string | null; pmsma: boolean } | null;
  checkups: Checkup[];
  plan: Record<PlanItem, { status: PlanStatus[PlanItem]; value: string | null }>;
  /** What the ASHA recorded per scheme (applied, received…); the engine fills in the rest. */
  schemes: Record<string, SchemeRecord>;
  contacts: { name: string; relation: string | null; phone: string }[];
  papers: { ref: string; kind: PaperKind; at: string; label?: string }[];
  numbers: { ambulance: string; emergency: string; maternalTransport: string; healthHelpline: string; womenHelpline: string };
};

export type MoneyItem = { scheme: Scheme; status: Exclude<SchemeRecord, 'not_eligible'>; missing: FactName[] };

export type TimelineItem = {
  key: string;
  kind: Checkup['kind'];
  date: IsoDate;
  checkupId: string | null;
  state: 'done' | 'missed' | 'today' | 'next' | 'later';
  facilityName?: string;
};

export type HomeView = {
  gestation: Gestation | null;
  approx: boolean;
  windowDays: number;
  next: NextThing;
  money: MoneyItem[];
  timeline: TimelineItem[];
  plan: { item: PlanItem; status: PlanStatus[PlanItem]; value: string | null }[];
  planDone: boolean;
};

/** Facts the engine uses: what is stored plus what follows from her dates today. */
export function motherFacts(b: HomeBundle, today: IsoDate): KnownFacts {
  const f: KnownFacts = { ...b.mother.facts };
  if (b.mother.state) f.state = b.mother.state as KnownFacts['state'];
  if (b.mother.edd) f.weeksPregnant = gestation(b.mother.edd, today).weeks;
  f.delivered = !!b.mother.deliveredAt;
  return f;
}

/** Money you can get: engine result, then what the ASHA recorded (applied / received wins). */
export function moneyFor(b: HomeBundle, today: IsoDate, schemes: readonly Scheme[] = SCHEMES): MoneyItem[] {
  const out: MoneyItem[] = [];
  for (const e of eligibility(schemes, motherFacts(b, today))) {
    const rec = b.schemes[e.scheme.id];
    if (rec === 'applied' || rec === 'received') out.push({ scheme: e.scheme, status: rec, missing: [] });
    else if (rec === 'not_eligible' || e.status === 'not_eligible') continue;
    else out.push({ scheme: e.scheme, status: rec === 'eligible' ? 'eligible' : e.status, missing: e.missing });
  }
  return out;
}

export function homeView(b: HomeBundle, today: IsoDate, schemes: readonly Scheme[] = SCHEMES): HomeView {
  const m = b.mother;
  const g = m.edd ? gestation(m.edd, today) : null;
  const approx = m.eddSource ? isApproximate(m.eddSource, m.eddVerified) : true;
  const windowDays = m.eddSource ? reminderWindowDays(m.eddSource, m.eddVerified) : 14;
  const money = moneyFor(b, today, schemes);
  const plan = PLAN_ORDER.map((item) => ({ item, status: b.plan[item]?.status ?? 'missing', value: b.plan[item]?.value ?? null }));
  const planStatus = Object.fromEntries(plan.map((p) => [p.item, p.status])) as PlanStatus;

  // Only money schemes become "the next thing" (JSSK and PMSMA are services: always on, nothing to apply for).
  const steps: SchemeStep[] = money
    .filter((x) => (x.scheme.kind === 'cash' || x.scheme.kind === 'kit') && x.status === 'eligible')
    .map((x) => ({ schemeId: x.scheme.id, status: 'eligible', step: x.scheme.steps[0] ?? '', documents: x.scheme.documents, office: x.scheme.office, amount: x.scheme.amount }));

  const next = nextThing({ today, weeksPregnant: g?.weeks ?? 0, checkups: b.checkups, plan: planStatus, schemeSteps: steps, windowDays });

  const open = b.checkups.filter((c) => !c.doneAt).sort((a, c) => a.dueDate.localeCompare(c.dueDate));
  const firstOpen = open[0]?.id;
  const timeline: TimelineItem[] = [...b.checkups]
    .sort((a, c) => a.dueDate.localeCompare(c.dueDate))
    .map((c) => {
      const d = diffDays(c.dueDate, today);
      let state: TimelineItem['state'] = 'later';
      if (c.doneAt) state = 'done';
      else if (d === 0) state = 'today';
      else if (d < -windowDays) state = 'missed';
      else if (d < 0 || c.id === firstOpen) state = 'next';
      return { key: c.id, kind: c.kind, date: c.dueDate, checkupId: c.id, state, facilityName: c.facilityName };
    });
  // PMSMA: the free check-up on the 9th, from the second trimester until delivery.
  if (g && g.weeks >= 13 && !m.deliveredAt) {
    const date = nextPmsmaDate(today);
    if (!m.edd || diffDays(m.edd, date) >= 0) {
      timeline.push({ key: `pmsma-${date}`, kind: 'PMSMA', date, checkupId: null, state: date === today ? 'today' : 'later' });
      timeline.sort((a, c) => a.date.localeCompare(c.date));
    }
  }

  return { gestation: g, approx, windowDays, next, money, timeline, plan, planDone: plan.every((p) => p.status === 'confirmed') };
}

/** Only the parts of a bundle a shared phone may say out loud (no name, no greeting). */
export function briefingLines(b: HomeBundle, v: HomeView): { id: string; params?: Record<string, string | number> }[] {
  if (b.mother.sharedPhone) return [];
  const lines: { id: string; params?: Record<string, string | number> }[] = [];
  if (b.mother.name) lines.push({ id: 'home.hello', params: { name: b.mother.name } });
  if (v.gestation) lines.push({ id: 'home.month', params: { month: v.gestation.month } });
  return lines;
}

/**
 * "When to call for help": the 7 pictures on Home (user-flows §2). Tapping one says
 * danger.overlay and offers SOS with that emergency already chosen.
 */
export const DANGER_SIGNS_HOME = [
  { id: 'bleeding', icon: '🩸', sos: 'bleeding' },
  { id: 'fits', icon: '⚡', sos: 'fits' },
  { id: 'headache', icon: '🤕', sos: 'pre_eclampsia' },
  { id: 'swelling', icon: '🖐️', sos: 'pre_eclampsia' },
  { id: 'movement', icon: '👶', sos: 'reduced_movement' },
  { id: 'fever', icon: '🌡️', sos: 'other' },
  { id: 'water', icon: '💧', sos: 'labour' },
] as const;
export type DangerSignId = (typeof DANGER_SIGNS_HOME)[number]['id'];
