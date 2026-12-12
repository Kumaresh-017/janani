/**
 * Pregnancy dating and the "date ladder" (user-flows.md §1).
 * All dates are ISO calendar dates 'YYYY-MM-DD' handled in UTC, so time zones never shift a day.
 *
 * Ladder (stop at the first step she can answer):
 *   1. card       — ASHA reads LMP/EDD from the MCP card photo
 *   2. lmp_month  — month of her last period (+ early / middle / late)
 *   3. months     — months pregnant (tiles 1–9)
 *   4. estimate   — baby moving? belly showing?
 */
export type IsoDate = string;
export type EddSource = 'card' | 'lmp_month' | 'months' | 'estimate';
export type MonthPart = 'early' | 'middle' | 'late';

const DAY = 86_400_000;
export const PREGNANCY_DAYS = 280;

function toMs(d: IsoDate): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) throw new Error(`Bad ISO date: ${d}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
function fromMs(ms: number): IsoDate {
  return new Date(ms).toISOString().slice(0, 10);
}
export function addDays(d: IsoDate, n: number): IsoDate {
  return fromMs(toMs(d) + n * DAY);
}
export function diffDays(later: IsoDate, earlier: IsoDate): number {
  return Math.round((toMs(later) - toMs(earlier)) / DAY);
}
export function todayIso(now: Date = new Date()): IsoDate {
  // Indian Standard Time, so "today" matches the mother's calendar
  return fromMs(now.getTime() + 5.5 * 3_600_000).slice(0, 10);
}

/** Naegele's rule: EDD = LMP + 280 days. */
export function eddFromLmp(lmp: IsoDate): IsoDate {
  return addDays(lmp, PREGNANCY_DAYS);
}
export function lmpFromEdd(edd: IsoDate): IsoDate {
  return addDays(edd, -PREGNANCY_DAYS);
}

export type Gestation = { weeks: number; days: number; month: number };

/** Completed weeks (+ days) and the pregnancy month (1–10) as mothers count it. */
export function gestation(edd: IsoDate, today: IsoDate): Gestation {
  const total = diffDays(today, lmpFromEdd(edd));
  const clamped = Math.max(0, total);
  const weeks = Math.floor(clamped / 7);
  return { weeks, days: clamped % 7, month: Math.min(10, Math.max(1, Math.ceil((clamped + 1) / 30.4))) };
}

/**
 * Step 2: "Which month did your last period start?" She names a calendar month (1–12) and
 * early / middle / late. We pick the most recent such month that is not in the future.
 */
export function lmpFromMonthAnswer(month: number, part: MonthPart, today: IsoDate): IsoDate {
  if (month < 1 || month > 12) throw new Error('month must be 1–12');
  const t = toMs(today);
  const year = new Date(t).getUTCFullYear();
  const day = part === 'early' ? 5 : part === 'middle' ? 15 : 25;
  for (const y of [year, year - 1]) {
    const ms = Date.UTC(y, month - 1, day);
    if (ms <= t) return fromMs(ms);
  }
  return fromMs(Date.UTC(year - 1, month - 1, day));
}

/** Step 3: months pregnant (1–9) → EDD, taking the middle of that month. */
export function eddFromMonths(months: number, today: IsoDate): IsoDate {
  const m = Math.min(9, Math.max(1, Math.round(months)));
  const daysPregnant = Math.round((m - 0.5) * 30.4);
  return eddFromLmp(addDays(today, -daysPregnant));
}

/**
 * Step 4: rough trimester from signs. Movement is usually felt from ~18–20 weeks,
 * a belly usually shows from ~12–16 weeks. Deliberately coarse; the ASHA verifies.
 */
export function eddFromSigns(signs: { babyMoving: boolean | null; bellyShowing: boolean | null }, today: IsoDate): IsoDate {
  const weeks = signs.babyMoving ? 26 : signs.bellyShowing ? 16 : 10;
  return eddFromLmp(addDays(today, -weeks * 7));
}

/** Reminder window (± days) while the date is unverified. Verified dates are exact. */
export function reminderWindowDays(source: EddSource, verified: boolean): number {
  if (verified || source === 'card') return 0;
  return 14;
}

/** True when the app must say "about N months" rather than a precise month. */
export function isApproximate(source: EddSource, verified: boolean): boolean {
  return !verified && source !== 'card';
}

/** Sanity check for an EDD entered by the ASHA: between 2 weeks ago and ~10 months ahead. */
export function isPlausibleEdd(edd: IsoDate, today: IsoDate): boolean {
  const d = diffDays(edd, today);
  return d >= -14 && d <= 300;
}
