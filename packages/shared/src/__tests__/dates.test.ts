import { describe, expect, it } from 'vitest';
import {
  addDays, diffDays, eddFromLmp, eddFromMonths, eddFromSigns, gestation, isApproximate,
  isPlausibleEdd, lmpFromMonthAnswer, reminderWindowDays, todayIso,
} from '../dates';
import { monthFromWeeks, parseMonths } from '../parse/answers';

describe('date helpers', () => {
  it('adds and diffs days across month and year ends', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(diffDays('2027-03-01', '2027-02-01')).toBe(28);
  });
  it('uses the Indian calendar day for "today"', () => {
    expect(todayIso(new Date('2026-12-07T20:00:00Z'))).toBe('2026-12-08');
  });
});

describe('date ladder', () => {
  const today = '2026-12-08';

  it('step 1 (card): EDD = LMP + 280 days', () => {
    expect(eddFromLmp('2026-05-20')).toBe('2027-02-24');
  });

  it('step 2 (period month): picks the most recent such month, never the future', () => {
    expect(lmpFromMonthAnswer(5, 'middle', today)).toBe('2026-05-15');
    expect(lmpFromMonthAnswer(12, 'late', today)).toBe('2025-12-25');
    expect(lmpFromMonthAnswer(12, 'early', today)).toBe('2026-12-05');
  });

  it('step 3 (months): 7 months today is about week 28', () => {
    const edd = eddFromMonths(7, today);
    const g = gestation(edd, today);
    expect(g.weeks).toBeGreaterThanOrEqual(27);
    expect(g.weeks).toBeLessThanOrEqual(29);
    expect(g.month).toBe(7);
  });

  it('step 4 (signs): movement means second half of pregnancy', () => {
    expect(gestation(eddFromSigns({ babyMoving: true, bellyShowing: true }, today), today).weeks).toBe(26);
    expect(gestation(eddFromSigns({ babyMoving: false, bellyShowing: true }, today), today).weeks).toBe(16);
    expect(gestation(eddFromSigns({ babyMoving: null, bellyShowing: null }, today), today).weeks).toBe(10);
  });

  it('month count agrees with the parser helper', () => {
    for (const w of [8, 13, 20, 28, 36, 40]) {
      const edd = addDays(today, (40 - w) * 7);
      expect(Math.abs(gestation(edd, today).month - monthFromWeeks(w))).toBeLessThanOrEqual(1);
    }
  });

  it('unverified dates are approximate with a ±14 day reminder window', () => {
    expect(isApproximate('months', false)).toBe(true);
    expect(isApproximate('card', false)).toBe(false);
    expect(isApproximate('estimate', true)).toBe(false);
    expect(reminderWindowDays('lmp_month', false)).toBe(14);
    expect(reminderWindowDays('lmp_month', true)).toBe(0);
  });

  it('rejects implausible EDDs typed by the ASHA', () => {
    expect(isPlausibleEdd('2027-03-01', today)).toBe(true);
    expect(isPlausibleEdd('2028-03-01', today)).toBe(false);
    expect(isPlausibleEdd('2026-10-01', today)).toBe(false);
  });
});

describe('parseMonths (month tiles / speech)', () => {
  it.each([
    ['7', 7], ['7 months', 7], ['seventh month', 7], ['सातवाँ महीना', 7], ['ஏழாம் மாதம்', 7], ['28 weeks', 7], ['10', 9],
  ] as const)('%s → %i', (text, m) => {
    expect(parseMonths(text)).toBe(m);
  });
  it.each(['soon', '', '15 months'])('rejects %s', (text) => {
    expect(parseMonths(text)).toBeNull();
  });
});
