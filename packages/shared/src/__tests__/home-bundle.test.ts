import { describe, expect, it } from 'vitest';
import { addDays, eddFromLmp } from '../dates';
import { briefingLines, homeView, moneyFor, type HomeBundle } from '../home/bundle';
import { REVIEWED_LANGS } from '../langs';
import { LINES } from '../content/lines';
import { rupees, SCHEMES, schemeText } from '../schemes/data';

const today = '2026-12-10';
const lmp = addDays(today, -(27 * 7 + 3));

/** Lakshmi as the seed writes her (scripts/seed.ts). */
function lakshmi(over: Partial<HomeBundle['mother']> = {}): HomeBundle {
  return {
    v: 1,
    at: `${today}T04:00:00Z`,
    mother: {
      id: 'm1', name: 'Lakshmi', village: 'Melur', district: 'Madurai', state: 'TN', lang: 'ta',
      edd: eddFromLmp(lmp), eddSource: 'card', eddVerified: true, sharedPhone: false, rchStatus: 'registered', deliveredAt: null,
      facts: { age: 24, gravida: 2, liveChildren: 1, rural: true, hasBankAccount: true, hasAadhaar: true, bpl: true, welfareCategory: true, govtEmployee: false, pmjayCard: true },
      ...over,
    },
    asha: { id: 'a1', name: 'Selvi', phone: '+919999900002', photoUrl: null },
    facility: { name: 'Melur PHC', phone: null, pmsma: true },
    checkups: [
      { id: 'c1', kind: 'ANC1', dueDate: addDays(lmp, 70), doneAt: addDays(lmp, 70) },
      { id: 'c2', kind: 'ANC2', dueDate: addDays(lmp, 140), doneAt: addDays(lmp, 140) },
      { id: 'c3', kind: 'TT', dueDate: addDays(lmp, 112), doneAt: addDays(lmp, 112) },
      { id: 'c4', kind: 'ANC3', dueDate: '2026-12-12', doneAt: null, facilityName: 'Melur PHC' },
    ],
    plan: {
      transport: { status: 'confirmed', value: '108' }, companion: { status: 'pending', value: 'mother-in-law' },
      money: { status: 'missing', value: null }, hospital: { status: 'confirmed', value: 'GH Melur' }, bloodDonor: { status: 'missing', value: null },
    },
    schemes: {},
    contacts: [{ name: 'Murugan', relation: 'husband', phone: '+910000000901' }],
    papers: [],
    numbers: { ambulance: '108', emergency: '112', maternalTransport: '102', healthHelpline: '104', womenHelpline: '181' },
  };
}

describe('scheme data (content/schemes)', () => {
  it('every scheme speaks all 5 reviewed languages and cites a checked source', () => {
    for (const s of SCHEMES) {
      for (const l of REVIEWED_LANGS) for (const f of ['name', 'say', 'next'] as const) expect(schemeText(s, f, l), `${s.id} ${f} ${l}`).toBeTruthy();
      expect(s.source.url, s.id).toMatch(/^https:\/\//);
      expect(s.source.checked, s.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const d of s.documents) expect(LINES[`doc.${d}`], `${s.id} doc.${d}`).toBeTruthy();
      expect(LINES[`office.${s.office}`], `${s.id} office`).toBeTruthy();
    }
  });
  it('ids are unique and JSSK comes first', () => {
    expect(new Set(SCHEMES.map((s) => s.id)).size).toBe(SCHEMES.length);
    expect([...SCHEMES].sort((a, b) => a.priority - b.priority)[0]!.id).toBe('jssk');
  });
  it('formats rupees the Indian way', () => {
    expect(rupees(700)).toBe('700');
    expect(rupees(18000)).toBe('18,000');
    expect(rupees(500000)).toBe('5,00,000');
  });
});

describe('Home for the demo mother (Lakshmi, Tamil Nadu, second baby, BPL)', () => {
  const v = homeView(lakshmi(), today);

  it('7th month from a verified card date', () => {
    expect(v.gestation).toMatchObject({ weeks: 27, month: 7 });
    expect(v.approx).toBe(false);
  });
  it('next thing: the check-up in two days', () => {
    expect(v.next).toMatchObject({ kind: 'checkup', overdue: false, inDays: 2 });
  });
  it('money: JSSK first; JSY (BPL), Muthulakshmi Reddy and Ayushman; not PMMVY (second baby)', () => {
    const ids = v.money.map((m) => m.scheme.id);
    expect(ids[0]).toBe('jssk');
    expect(ids).toEqual(expect.arrayContaining(['pmsma', 'jsy_hps', 'tn_mrmbs', 'pmjay']));
    expect(ids).not.toContain('pmmvy');
    expect(ids).not.toContain('jsy_lps');
    expect(ids).not.toContain('gj_namo_shree');
    expect(v.money.find((m) => m.scheme.id === 'pmmvy_girl')?.status).toBe('maybe');
  });
  it('what the ASHA recorded wins over the engine', () => {
    const b = lakshmi();
    b.schemes = { tn_mrmbs: 'applied', pmjay: 'not_eligible' };
    const m = moneyFor(b, today);
    expect(m.find((x) => x.scheme.id === 'tn_mrmbs')?.status).toBe('applied');
    expect(m.map((x) => x.scheme.id)).not.toContain('pmjay');
  });
  it('timeline: done, next, and the PMSMA free check-up on the 9th', () => {
    expect(v.timeline.filter((t) => t.state === 'done')).toHaveLength(3);
    expect(v.timeline.find((t) => t.kind === 'ANC3')?.state).toBe('next');
    expect(v.timeline.find((t) => t.kind === 'PMSMA')?.date).toBe('2027-01-09');
  });
  it('plan: 5 items in order; not done while any is missing', () => {
    expect(v.plan.map((p) => p.item)).toEqual(['transport', 'companion', 'money', 'hospital', 'bloodDonor']);
    expect(v.planDone).toBe(false);
  });
  it('after the check-up and with the plan complete, a scheme step comes next', () => {
    const b = lakshmi();
    b.checkups = b.checkups.map((c) => ({ ...c, doneAt: c.doneAt ?? today }));
    for (const k of Object.keys(b.plan) as (keyof HomeBundle['plan'])[]) b.plan[k] = { status: 'confirmed', value: 'x' };
    const n = homeView(b, today).next;
    expect(n.kind).toBe('scheme');
    // cash schemes only: never JSSK or PMSMA
    if (n.kind === 'scheme') expect(['jssk', 'pmsma', 'pmjay']).not.toContain(n.step.schemeId);
  });
  it('a missed check-up (verified date) shows as missed and comes first', () => {
    const b = lakshmi();
    b.checkups[3] = { ...b.checkups[3]!, dueDate: addDays(today, -5) };
    const w = homeView(b, today);
    expect(w.next).toMatchObject({ kind: 'checkup', overdue: true });
    expect(w.timeline.find((t) => t.kind === 'ANC3')?.state).toBe('missed');
  });
  it('the daily briefing says her name and month; on a shared phone it says nothing', () => {
    expect(briefingLines(lakshmi(), v).map((l) => l.id)).toEqual(['home.hello', 'home.month']);
    expect(briefingLines(lakshmi({ sharedPhone: true }), v)).toEqual([]);
  });
});

describe('Home in other states', () => {
  it('Uttar Pradesh (low-performing): JSY for every mother, first baby gets PMMVY when in a listed category', () => {
    const b = lakshmi({ state: 'UP', facts: { age: 21, gravida: 1, liveChildren: 0, welfareCategory: true, govtEmployee: false } });
    const ids = moneyFor(b, today).map((m) => m.scheme.id);
    expect(ids).toEqual(expect.arrayContaining(['jssk', 'jsy_lps', 'pmmvy']));
    expect(ids).not.toContain('tn_mrmbs');
    expect(ids).not.toContain('jsy_hps');
  });
  it('a Door B mother with few facts sees "ask your ASHA" (maybe), not a wrong no', () => {
    const b = lakshmi({ state: 'MH', facts: {} });
    const m = moneyFor(b, today);
    expect(m.find((x) => x.scheme.id === 'pmmvy')?.status).toBe('maybe');
    expect(m.find((x) => x.scheme.id === 'jsy_hps')?.status).toBe('maybe');
  });
  it('Karnataka (Kavya, first pregnancy, BPL): Prasooti Araike, Mathrupoorna, Madilu Kit, PMMVY, JSSK', () => {
    const b = lakshmi({
      state: 'KA',
      lang: 'kn',
      facts: { age: 23, gravida: 1, liveChildren: 0, bpl: true, welfareCategory: true, govtEmployee: false },
    });
    const ids = moneyFor(b, today).map((m) => m.scheme.id);
    expect(ids).toEqual(expect.arrayContaining(['jssk', 'pmmvy', 'ka_prasooti_araike', 'ka_mathrupoorna', 'ka_madilu_kit']));
    expect(ids).not.toContain('tn_mrmbs');
    expect(ids).not.toContain('mp_shramik_prasuti');
  });
  it('Madhya Pradesh (Rekha, first pregnancy, Sambal/welfare): Shramik Seva Prasuti Sahayata, PMMVY, JSY LPS, JSSK', () => {
    const b = lakshmi({
      state: 'MP',
      lang: 'hi',
      facts: { age: 22, gravida: 1, liveChildren: 0, welfareCategory: true, govtEmployee: false },
    });
    const ids = moneyFor(b, today).map((m) => m.scheme.id);
    expect(ids).toEqual(expect.arrayContaining(['jssk', 'jsy_lps', 'pmmvy', 'mp_shramik_prasuti']));
    expect(ids).not.toContain('ka_prasooti_araike');
  });
});
