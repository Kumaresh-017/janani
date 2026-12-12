import { describe, expect, it } from 'vitest';
import { ancPlan, eddFromAnswers, nextStep, remainingSteps, type OnbState } from '../onboarding/flow';
import { contactAddedSms } from '../sms';
import { diffDays } from '../dates';

const today = '2026-12-10';

// ONBOARDING REDESIGN (docs §1): self sign-up is three zero-typing screens. Completion needs
// only name + (months OR a derivable EDD), plus the Door A "is this you?" confirmation.
// first baby / village / landmark / ASHA / contact / card / shared are DEFERRED to cards after Home.
describe('onboarding order', () => {
  it('Door B asks only name, then when she is due', () => {
    expect(remainingSteps({ door: 'B' })).toEqual(['name', 'months']);
  });

  it('Door A for the demo mother: just confirm it is her', () => {
    const lakshmi: OnbState = { door: 'A', name: 'Lakshmi', hasEdd: true, firstBaby: false, village: 'Melur', asha: 'linked', contact: 'added', cardKnown: true };
    expect(remainingSteps(lakshmi)).toEqual(['doorA']);
  });

  it('Door A still asks when she is due if the ASHA left it blank', () => {
    expect(remainingSteps({ door: 'A', name: 'Priya', village: 'Melur', asha: 'linked' })).toEqual(['doorA', 'months']);
  });

  it('date ladder: "don\'t know" months → last period month → part of month → done', () => {
    let s: OnbState = { door: 'B', name: 'Meena', months: 'unknown' };
    expect(nextStep(s)).toBe('lmpMonth');
    s = { ...s, lmp: { month: 7 } };
    expect(nextStep(s)).toBe('lmpPart');
    s = { ...s, lmp: { month: 7, part: 'early' } };
    expect(nextStep(s)).toBe('done');
  });

  it('date ladder: no month either → baby moving → belly (only if not moving) → done', () => {
    let s: OnbState = { door: 'B', name: 'Meena', months: 'unknown', lmp: 'unknown' };
    expect(nextStep(s)).toBe('moving');
    expect(nextStep({ ...s, moving: true })).toBe('done');
    s = { ...s, moving: false };
    expect(nextStep(s)).toBe('belly');
    expect(nextStep({ ...s, belly: null })).toBe('done');
  });
});

describe('due date from answers', () => {
  it('months pregnant', () => {
    const r = eddFromAnswers({ months: 7 }, today)!;
    expect(r.source).toBe('months');
    // 7th month ≈ 6.5 × 30.4 days pregnant → about 83 days to go
    expect(diffDays(r.edd, today)).toBeGreaterThan(70);
    expect(diffDays(r.edd, today)).toBeLessThan(100);
  });
  it('last period month', () => {
    const r = eddFromAnswers({ months: 'unknown', lmp: { month: 7, part: 'early' } }, today)!;
    expect(r).toMatchObject({ source: 'lmp_month', lmp: '2026-07-05' });
  });
  it('signs only', () => {
    expect(eddFromAnswers({ months: 'unknown', lmp: 'unknown', moving: true }, today)!.source).toBe('estimate');
  });
  it('nothing yet', () => {
    expect(eddFromAnswers({}, today)).toBeNull();
  });
});

describe('check-up plan', () => {
  it('skips visits whose window has passed', () => {
    const lmp = '2026-06-01'; // ~27 weeks on 2026-12-10
    expect(ancPlan(lmp, today).map((c) => c.kind)).toEqual(['ANC3', 'ANC4']);
  });
  it('a new pregnancy gets all four', () => {
    expect(ancPlan('2026-11-20', today)).toHaveLength(4);
  });
});

describe('sms', () => {
  it('uses her language, falling back for other languages', () => {
    expect(contactAddedSms('ta', 'லட்சுமி')).toContain('லட்சுமி');
    expect(contactAddedSms('mai', 'Rubi')).toContain('जननी'); // Maithili → Hindi
  });
});

describe('nearestState', () => {
  it('finds the demo villages', async () => {
    const { nearestState } = await import('../langs');
    expect(nearestState(10.03, 78.34)).toBe('TN'); // Melur
    expect(nearestState(26.98, 81.16)).toBe('UP'); // Dewa
    expect(nearestState(18.84, 73.88)).toBe('MH'); // Khed
    expect(nearestState(22.41, 72.9)).toBe('GJ'); // Borsad
    expect(nearestState(51.5, -0.1)).toBeNull();
  });
});
