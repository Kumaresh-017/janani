import { describe, expect, it } from 'vitest';
import { nextPmsmaDate, nextThing, type Checkup, type PlanStatus } from '../home/nextThing';
import { eligibility, evaluate, JSY_LPS, moneyYouCanGet, type Scheme } from '../schemes/engine';
import { suggestedLangs, contentLang, LANG_CODES, LANGS } from '../langs';
import { phoneForReadback, toE164 } from '../parse/validate';

// Test fixtures only — real scheme data is content/schemes/*.json (M4).
const src = { url: 'https://example.invalid', checked: '2026-12-08' };
const SCHEMES: Scheme[] = [
  { id: 'pmmvy', level: 'central', kind: 'cash', name: { en: 'PMMVY' }, amount: 5000, benefit: 'cash', priority: 2,
    rules: { all: [{ fact: 'gravida', op: 'eq', value: 1 }, { fact: 'welfareCategory', op: 'eq', value: true }, { not: { fact: 'govtEmployee', op: 'eq', value: true } }] },
    documents: ['aadhaar', 'bank_passbook', 'mcp_card'], office: 'anganwadi', steps: ['register'], source: src },
  { id: 'jssk', level: 'central', kind: 'service', name: { en: 'JSSK' }, benefit: 'free delivery', priority: 0,
    rules: { always: true }, documents: ['mcp_card'], office: 'phc', steps: ['go'], source: src },
  { id: 'jsy', level: 'central', kind: 'cash', name: { en: 'JSY' }, amount: 1400, benefit: 'cash', priority: 1,
    rules: { any: [{ fact: 'state', op: 'in', value: [...JSY_LPS] }, { fact: 'bpl', op: 'eq', value: true }, { fact: 'scSt', op: 'eq', value: true }] },
    documents: ['aadhaar', 'bank_passbook'], office: 'phc', steps: ['deliver'], source: src },
  { id: 'tn_mrmbs', level: 'state', state: 'TN', kind: 'cash', name: { en: 'MRMBS' }, amount: 18000, benefit: 'cash', priority: 3,
    rules: { all: [{ fact: 'age', op: 'gte', value: 19 }, { fact: 'liveChildren', op: 'lte', value: 1 }] },
    documents: ['aadhaar', 'bank_passbook', 'rch_number'], office: 'phc', steps: ['register'], source: src },
];

describe('scheme rules engine', () => {
  it('three-valued logic: unknown facts give "maybe" and say what to ask', () => {
    const r = eligibility(SCHEMES, { state: 'TN', gravida: 1 });
    const pmmvy = r.find((e) => e.scheme.id === 'pmmvy')!;
    expect(pmmvy.status).toBe('maybe');
    expect(pmmvy.missing.sort()).toEqual(['govtEmployee', 'welfareCategory']);
  });

  it('JSSK always comes first; state schemes only in their state', () => {
    const tn = eligibility(SCHEMES, { state: 'TN', gravida: 1, welfareCategory: true, govtEmployee: false, bpl: true, age: 22, liveChildren: 0 });
    expect(tn.map((e) => e.scheme.id)).toEqual(['jssk', 'jsy', 'pmmvy', 'tn_mrmbs']);
    expect(tn.every((e) => e.status === 'eligible')).toBe(true);
    const up = eligibility(SCHEMES, { state: 'UP' });
    expect(up.map((e) => e.scheme.id)).not.toContain('tn_mrmbs');
  });

  it('JSY: everyone in a low-performing state, only BPL/SC/ST elsewhere', () => {
    const jsy = SCHEMES.find((s) => s.id === 'jsy')!.rules;
    expect(evaluate(jsy, { state: 'BR' })).toBe(true);
    expect(evaluate(jsy, { state: 'TN', bpl: false, scSt: false })).toBe(false);
    expect(evaluate(jsy, { state: 'TN' })).toBe('unknown');
  });

  it('"Money you can get" hides schemes she is not eligible for', () => {
    const m = moneyYouCanGet(SCHEMES, { state: 'TN', gravida: 2, welfareCategory: true, govtEmployee: false, bpl: false, scSt: false, age: 30, liveChildren: 1 });
    expect(m.map((e) => e.scheme.id)).toEqual(['jssk', 'tn_mrmbs']);
  });
});

describe('next thing to do (exactly one)', () => {
  const today = '2026-12-08';
  const plan: PlanStatus = { transport: 'confirmed', companion: 'missing', money: 'missing', hospital: 'confirmed', bloodDonor: 'missing' };
  const anc = (dueDate: string, doneAt: string | null = null): Checkup => ({ id: dueDate, kind: 'ANC3', dueDate, doneAt });
  const base = { today, weeksPregnant: 29, plan, schemeSteps: [] };

  it('1. overdue check-up wins', () => {
    const r = nextThing({ ...base, checkups: [anc('2026-12-10'), anc('2026-12-01')] });
    expect(r).toMatchObject({ kind: 'checkup', overdue: true, inDays: -7 });
  });
  it('2. then a check-up within 3 days', () => {
    expect(nextThing({ ...base, checkups: [anc('2026-12-10'), anc('2026-11-01', '2026-11-02')] })).toMatchObject({ kind: 'checkup', overdue: false, inDays: 2 });
  });
  it('an unverified date is not overdue inside its ±14 day window', () => {
    expect(nextThing({ ...base, checkups: [anc('2026-12-01')], windowDays: 14 })).toMatchObject({ kind: 'checkup', overdue: false });
  });
  it('3. then the first missing birth-plan item', () => {
    expect(nextThing({ ...base, checkups: [anc('2026-12-20')] })).toEqual({ kind: 'plan', item: 'companion' });
  });
  it('4. then a scheme step, 5. then the tip', () => {
    const full: PlanStatus = { transport: 'confirmed', companion: 'confirmed', money: 'pending', hospital: 'confirmed', bloodDonor: 'confirmed' };
    const step = { schemeId: 'pmmvy', status: 'eligible' as const, step: 'register', documents: [], office: 'anganwadi' as const };
    expect(nextThing({ ...base, plan: full, checkups: [], schemeSteps: [step] })).toMatchObject({ kind: 'scheme' });
    expect(nextThing({ ...base, plan: full, checkups: [], schemeSteps: [] })).toEqual({ kind: 'tip', week: 29 });
  });
  it('PMSMA is the 9th of the month', () => {
    expect(nextPmsmaDate('2026-12-08')).toBe('2026-12-09');
    expect(nextPmsmaDate('2026-12-10')).toBe('2027-01-09');
  });
});

describe('languages', () => {
  it('has the 22 scheduled languages plus English', () => {
    expect(LANG_CODES.length).toBe(23);
    expect(LANG_CODES.filter((c) => LANGS[c].voice === 'device').length).toBe(12);
  });
  it('orders tiles by state, then Hindi and English', () => {
    expect(suggestedLangs('TN')).toEqual(['ta', 'hi', 'en']);
    expect(suggestedLangs('AS')).toEqual(['as', 'bn', 'brx', 'hi', 'en']);
    expect(suggestedLangs(null, 'mr-IN')).toEqual(['mr', 'hi', 'en']);
  });
  it('non-reviewed languages fall back to reviewed health content', () => {
    expect(contentLang('ta')).toBe('ta');
    expect(contentLang('mai')).toBe('hi');
    expect(contentLang('kok')).toBe('mr');
  });
});

describe('phone helpers', () => {
  it('formats E.164 and read-back groups', () => {
    expect(toE164('098765 43210')).toBe('+919876543210');
    expect(phoneForReadback('+91 98765-43210')).toBe('98765 43210');
    expect(toE164('12345')).toBeNull();
  });
});
