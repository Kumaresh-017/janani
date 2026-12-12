import type { StateCode } from '../langs';

/**
 * Deterministic scheme-eligibility engine. Scheme data lives in content/schemes/*.json
 * (hand-checked against official sources). Claude only EXPLAINS results; it never decides them.
 *
 * Three-valued logic: a rule whose facts are not known yet evaluates to 'unknown', which
 * turns into "maybe" plus the list of facts to ask — that is how bank / BPL questions are
 * asked only when a scheme needs them.
 */

export type Facts = {
  state: StateCode;
  rural: boolean;
  age: number;
  /** This pregnancy's number: 1 = first pregnancy */
  gravida: number;
  liveChildren: number;
  bpl: boolean;
  scSt: boolean;
  /** Ration card, MGNREGA job card, e-Shram, PM-JAY card, income < ₹8 lakh, etc. (PMMVY 2.0 categories) */
  welfareCategory: boolean;
  govtEmployee: boolean;
  hasBankAccount: boolean;
  hasAadhaar: boolean;
  pmjayCard: boolean;
  weeksPregnant: number;
  delivered: boolean;
  /** Sex of the baby when delivered (PMMVY second-child benefit is for a girl) */
  babyGirl: boolean;
};
export type FactName = keyof Facts;
export type KnownFacts = Partial<Facts>;

export type Rule =
  | { all: Rule[] }
  | { any: Rule[] }
  | { not: Rule }
  | { fact: FactName; op: 'eq' | 'neq'; value: string | number | boolean }
  | { fact: FactName; op: 'lt' | 'lte' | 'gt' | 'gte'; value: number }
  | { fact: FactName; op: 'in'; value: (string | number)[] }
  | { always: true };

export type Tri = true | false | 'unknown';

export type DocumentId =
  | 'aadhaar' | 'bank_passbook' | 'mcp_card' | 'rch_number' | 'bpl_card' | 'ration_card' | 'caste_certificate'
  | 'birth_certificate' | 'discharge_slip' | 'photo' | 'pmjay_card' | 'mobile_number';

export type OfficeKind = 'asha' | 'anganwadi' | 'sub_centre' | 'phc' | 'chc' | 'district_hospital' | 'block_office' | 'online';

export type Scheme = {
  id: string;
  level: 'central' | 'state';
  state?: StateCode;
  kind: 'cash' | 'service' | 'insurance' | 'kit';
  /** Display name per language; at least 'en' */
  name: Record<string, string>;
  /** What Janani says about it, per language (spoken style) */
  say?: Record<string, string>;
  /** The one next step, per language */
  next?: Record<string, string>;
  /** What still needs an official check (for reviewers; never shown) */
  review?: string;
  /** Total benefit in rupees (cash schemes) */
  amount?: number;
  /** i18n key or plain English summary of the benefit */
  benefit: string;
  rules: Rule;
  documents: DocumentId[];
  office: OfficeKind;
  /** Ordered steps (English source; translated in content pipeline) */
  steps: string[];
  /** Lower comes first. JSSK = 0 so it is always shown first. */
  priority: number;
  source: { url: string; checked: string };
};

export type Eligibility = {
  scheme: Scheme;
  status: 'eligible' | 'maybe' | 'not_eligible';
  /** Facts that would settle a 'maybe' */
  missing: FactName[];
};

/** Collects the unknown leaf facts of a rule, descending only into branches that are themselves 'unknown'. */
function collectUnknown(rule: Rule, facts: KnownFacts, out: Set<FactName>): void {
  if (evaluate(rule, facts) !== 'unknown') return;
  if ('all' in rule) rule.all.forEach((r) => collectUnknown(r, facts, out));
  else if ('any' in rule) rule.any.forEach((r) => collectUnknown(r, facts, out));
  else if ('not' in rule) collectUnknown(rule.not, facts, out);
  else if ('fact' in rule) out.add(rule.fact);
}

export function evaluate(rule: Rule, facts: KnownFacts): Tri {
  if ('always' in rule) return true;
  if ('all' in rule) {
    let unknown = false;
    for (const r of rule.all) {
      const v = evaluate(r, facts);
      if (v === false) return false;
      if (v === 'unknown') unknown = true;
    }
    return unknown ? 'unknown' : true;
  }
  if ('any' in rule) {
    let unknown = false;
    for (const r of rule.any) {
      const v = evaluate(r, facts);
      if (v === true) return true;
      if (v === 'unknown') unknown = true;
    }
    return unknown ? 'unknown' : false;
  }
  if ('not' in rule) {
    const v = evaluate(rule.not, facts);
    return v === 'unknown' ? 'unknown' : !v;
  }
  const actual = facts[rule.fact];
  if (actual === undefined || actual === null) return 'unknown';
  switch (rule.op) {
    case 'eq': return actual === rule.value;
    case 'neq': return actual !== rule.value;
    case 'lt': return typeof actual === 'number' && actual < rule.value;
    case 'lte': return typeof actual === 'number' && actual <= rule.value;
    case 'gt': return typeof actual === 'number' && actual > rule.value;
    case 'gte': return typeof actual === 'number' && actual >= rule.value;
    case 'in': return rule.value.includes(actual as string | number);
  }
}

/** Facts this rule needs that are not known yet (what to ask next). */
export function missingFacts(rule: Rule, facts: KnownFacts): FactName[] {
  const out = new Set<FactName>();
  collectUnknown(rule, facts, out);
  return [...out];
}

/** Schemes that apply in her state, with eligibility. JSSK (priority 0) first, then by amount. */
export function eligibility(schemes: readonly Scheme[], facts: KnownFacts): Eligibility[] {
  return schemes
    .filter((s) => s.level === 'central' || (facts.state !== undefined && s.state === facts.state))
    .map((scheme): Eligibility => {
      const v = evaluate(scheme.rules, facts);
      return {
        scheme,
        status: v === true ? 'eligible' : v === false ? 'not_eligible' : 'maybe',
        missing: v === 'unknown' ? missingFacts(scheme.rules, facts) : [],
      };
    })
    .sort((a, b) => a.scheme.priority - b.scheme.priority || (b.scheme.amount ?? 0) - (a.scheme.amount ?? 0));
}

/** Eligible or maybe — what the "Money you can get" card shows. */
export function moneyYouCanGet(schemes: readonly Scheme[], facts: KnownFacts): Eligibility[] {
  return eligibility(schemes, facts).filter((e) => e.status !== 'not_eligible');
}

/** Low Performing States under JSY (all pregnant women eligible for institutional delivery cash). */
export const JSY_LPS: readonly StateCode[] = ['UP', 'UK', 'BR', 'JH', 'MP', 'CG', 'AS', 'RJ', 'OD', 'JK'];
