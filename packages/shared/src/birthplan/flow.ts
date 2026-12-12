import type { Language, TranslationKey } from '../i18n';
import { DEFAULT_NUMBERS } from '../safety/numbers';
import { isDangerSign, isLowMood, isMedicalQuestion, isSelfHarm, isSosRequest, safetyText } from '../safety/rules';
import { cleanAnswer, isDontKnow, parseName, parsePregnancy, parseYesNo, type PregnancyAnswer, weeksPregnant } from '../parse/answers';

export const PLAN_ITEMS = ['transport', 'companion', 'money', 'hospital', 'bloodDonor'] as const;
export type PlanItem = (typeof PLAN_ITEMS)[number];
export type Step = 'name' | 'feeling' | 'pregnancy' | PlanItem | 'readback' | 'done' | 'stopped';
const STEPS: readonly Step[] = ['name', 'feeling', 'pregnancy', ...PLAN_ITEMS, 'readback', 'done'];

export type ItemStatus = 'missing' | 'confirmed' | 'pending';
export type PlanEntry = { status: ItemStatus; value: string | null };
export type Plan = Record<PlanItem, PlanEntry>;
export type Flags = { urgent: boolean; needsVisit: boolean; askedMedical: boolean; planNeedsReview: boolean };

export type FlowState = {
  step: Step; phase: 'ask' | 'confirm';
  candidate: string | null; candidatePregnancy: PregnancyAnswer | null;
  misses: number; dontKnows: number;
  name: string | null; weeksPregnant: number | null;
  plan: Plan; flags: Flags;
};

export type SayParam = string | number | { key: TranslationKey };
export type Say = { key: TranslationKey; params?: Record<string, SayParam> };
export type FlowEvent = 'danger' | 'sosRequest' | 'noResponse';
export type FlowResult = { state: FlowState; say: Say[]; event?: FlowEvent };

export const MAX_MISSES = 3;
export const MAX_DONT_KNOWS = 2;

export function isPlanItem(step: Step): step is PlanItem {
  return (PLAN_ITEMS as readonly Step[]).includes(step);
}

export function emptyPlan(): Plan {
  return {
    transport: { status: 'missing', value: null },
    companion: { status: 'missing', value: null },
    money: { status: 'missing', value: null },
    hospital: { status: 'missing', value: null },
    bloodDonor: { status: 'missing', value: null },
  };
}

export function initialState(): FlowState {
  return { step: 'name', phase: 'ask', candidate: null, candidatePregnancy: null, misses: 0, dontKnows: 0, name: null, weeksPregnant: null, plan: emptyPlan(), flags: { urgent: false, needsVisit: false, askedMedical: false, planNeedsReview: false } };
}

export function confirmedCount(plan: Plan): number {
  return PLAN_ITEMS.filter((i) => plan[i].status === 'confirmed').length;
}

const ASK: Record<PlanItem, TranslationKey> = { transport: 'flow.ask.transport', companion: 'flow.ask.companion', money: 'flow.ask.money', hospital: 'flow.ask.hospital', bloodDonor: 'flow.ask.bloodDonor' };
const HELP: Record<PlanItem, TranslationKey> = { transport: 'flow.help.transport', companion: 'flow.help.companion', money: 'flow.help.money', hospital: 'flow.help.hospital', bloodDonor: 'flow.help.bloodDonor' };
const CONFIRM: Record<PlanItem, TranslationKey> = { transport: 'flow.confirm.transport', companion: 'flow.confirm.companion', money: 'flow.confirm.money', hospital: 'flow.confirm.hospital', bloodDonor: 'flow.confirm.bloodDonor' };

function planValue(entry: PlanEntry): SayParam {
  if (entry.status === 'confirmed' && entry.value) return entry.value;
  return { key: entry.status === 'pending' ? 'plan.pending' : 'plan.missing' };
}

export function prompt(state: FlowState): Say[] {
  const { step } = state;
  if (step === 'name') return [{ key: 'flow.ask.name' }];
  if (step === 'feeling') return state.name ? [{ key: 'flow.ask.feeling', params: { name: state.name } }] : [{ key: 'flow.ask.feelingNoName' }];
  if (step === 'pregnancy') return [{ key: 'flow.ask.pregnancy' }];
  if (isPlanItem(step)) return [{ key: ASK[step] }];
  if (step === 'readback') {
    const { plan } = state;
    return [{ key: 'flow.readback', params: { transport: planValue(plan.transport), companion: planValue(plan.companion), money: planValue(plan.money), hospital: planValue(plan.hospital), bloodDonor: planValue(plan.bloodDonor) } }];
  }
  return [];
}

function confirmPrompt(state: FlowState): Say[] {
  const { step } = state;
  if (step === 'name') return [{ key: 'flow.confirm.name', params: { value: state.candidate ?? '' } }];
  if (step === 'pregnancy' && state.candidatePregnancy) {
    const { unit, value } = state.candidatePregnancy;
    return [{ key: unit === 'week' ? 'flow.confirm.weeks' : 'flow.confirm.months', params: { value } }];
  }
  if (isPlanItem(step)) return [{ key: CONFIRM[step], params: { value: state.candidate ?? '' } }];
  return prompt(state);
}

function currentQuestion(state: FlowState): Say[] {
  return state.phase === 'confirm' ? confirmPrompt(state) : prompt(state);
}

export function start(state: FlowState = initialState()): FlowResult {
  return { state, say: [{ key: 'flow.greeting' }, ...prompt(state)] };
}

export function repeat(state: FlowState): FlowResult {
  return { state, say: currentQuestion(state) };
}

/** A step is skipped when its answer is already known (from onboarding or an earlier talk). */
function needed(state: FlowState, step: Step): boolean {
  if (step === 'name') return !state.name;
  if (step === 'pregnancy') return state.weeksPregnant == null;
  if (isPlanItem(step)) return state.plan[step].status !== 'confirmed';
  return true;
}

function nextStep(state: FlowState, fromIndex: number): Step {
  for (let i = fromIndex + 1; i < STEPS.length; i++) {
    if (needed(state, STEPS[i])) return STEPS[i];
  }
  return 'done';
}

/** Start a talk from what is already saved, so the mother is only asked what is still missing. */
export function initialStateFrom(saved: { name: string | null; weeksPregnant: number | null; plan: Plan } | null): FlowState {
  const base = initialState();
  if (!saved) return base;
  const filled: FlowState = { ...base, name: saved.name, weeksPregnant: saved.weeksPregnant, plan: saved.plan };
  return { ...filled, step: nextStep(filled, -1) };
}

function advance(state: FlowState, before: Say[] = []): FlowResult {
  const next = nextStep(state, STEPS.indexOf(state.step));
  const moved: FlowState = { ...state, step: next, phase: 'ask', candidate: null, candidatePregnancy: null, misses: 0, dontKnows: 0 };
  const closing: Say[] = next === 'done' ? [{ key: 'flow.done' }] : prompt(moved);
  return { state: moved, say: [...before, ...closing] };
}

function giveUp(state: FlowState, reason: Say): FlowResult {
  const { step } = state;
  if (isPlanItem(step)) {
    return advance({ ...state, plan: { ...state.plan, [step]: { status: 'pending', value: null } satisfies PlanEntry } }, [reason]);
  }
  if (step === 'readback') return advance({ ...state, flags: { ...state.flags, planNeedsReview: true } }, [reason]);
  return advance(state, [reason]);
}

function miss(state: FlowState, hint: Say[]): FlowResult {
  const misses = state.misses + 1;
  if (misses >= MAX_MISSES) return giveUp(state, { key: 'flow.moveOn' });
  return { state: { ...state, misses }, say: hint };
}

function silence(state: FlowState): FlowResult {
  const misses = state.misses + 1;
  if (misses < MAX_MISSES) return { state: { ...state, misses }, say: [{ key: 'flow.notHeard' }, ...currentQuestion(state)] };
  const moved = giveUp(state, { key: 'flow.moveOn' });
  if (moved.state.step === 'done') return { ...moved, event: 'noResponse' };
  return { state: moved.state, say: [{ key: 'flow.moveOn' }, { key: 'flow.waiting' }], event: 'noResponse' };
}

function commitState(state: FlowState): FlowState {
  const { step } = state;
  if (step === 'name') return { ...state, name: state.candidate };
  if (step === 'pregnancy' && state.candidatePregnancy) return { ...state, weeksPregnant: weeksPregnant(state.candidatePregnancy) };
  if (isPlanItem(step)) return { ...state, plan: { ...state.plan, [step]: { status: 'confirmed', value: state.candidate } } };
  return state;
}

function hearConfirm(state: FlowState, text: string): FlowResult {
  const answer = parseYesNo(text);
  if (answer === 'yes') {
    const before: Say[] = isPlanItem(state.step) ? [{ key: 'flow.saved' }] : [];
    return advance(commitState(state), before);
  }
  if (answer === 'no') {
    const again: FlowState = { ...state, phase: 'ask', candidate: null, candidatePregnancy: null };
    return { state: again, say: [{ key: 'flow.askAgain' }, ...prompt(again)] };
  }
  return miss(state, [{ key: 'flow.yesOrNo' }, ...confirmPrompt(state)]);
}

function hearAnswer(state: FlowState, text: string, language: Language): FlowResult {
  const { step } = state;
  if (step === 'name') {
    const name = parseName(text);
    if (!name) return miss(state, [{ key: 'flow.help.name' }]);
    const next: FlowState = { ...state, phase: 'confirm', candidate: name };
    return { state: next, say: confirmPrompt(next) };
  }
  if (step === 'feeling') {
    if (isLowMood(text, language)) return advance({ ...state, flags: { ...state.flags, needsVisit: true } }, [{ key: 'flow.lowMood' }]);
    return advance(state, [{ key: 'flow.feelingThanks' }]);
  }
  if (step === 'pregnancy') {
    const answer = parsePregnancy(text);
    if (!answer) return miss(state, [{ key: 'flow.help.pregnancy' }]);
    const next: FlowState = { ...state, phase: 'confirm', candidatePregnancy: answer };
    return { state: next, say: confirmPrompt(next) };
  }
  if (isPlanItem(step)) {
    if (isDontKnow(text)) {
      const dontKnows = state.dontKnows + 1;
      if (dontKnows >= MAX_DONT_KNOWS) return giveUp(state, { key: 'flow.pendingAsha' });
      return { state: { ...state, dontKnows }, say: [{ key: HELP[step] }] };
    }
    const value = cleanAnswer(text);
    if (!value) return miss(state, [{ key: 'flow.notHeard' }, ...prompt(state)]);
    const next: FlowState = { ...state, phase: 'confirm', candidate: value };
    return { state: next, say: confirmPrompt(next) };
  }
  if (step === 'readback') {
    const answer = parseYesNo(text);
    if (answer === 'yes') return advance(state);
    if (answer === 'no') return advance({ ...state, flags: { ...state.flags, planNeedsReview: true } }, [{ key: 'flow.readbackNo' }]);
    return miss(state, [{ key: 'flow.yesOrNo' }, ...prompt(state)]);
  }
  return { state, say: [] };
}

export function hear(state: FlowState, text: string, language: Language = 'en'): FlowResult {
  if (state.step === 'done' || state.step === 'stopped') return { state, say: [] };
  if (text.trim().length === 0) return silence(state);
  const safe = safetyText(text, state.step);
  if (isDangerSign(safe, language)) return { state: { ...state, step: 'stopped', flags: { ...state.flags, urgent: true } }, say: [{ key: 'safety.dangerSigns', params: { number: DEFAULT_NUMBERS.ambulance } }], event: 'danger' };
  if (isSosRequest(safe, language)) return { state, say: [{ key: 'flow.sosOffer' }], event: 'sosRequest' };
  if (isSelfHarm(safe, language)) {
    const flagged: FlowState = { ...state, flags: { ...state.flags, urgent: true, needsVisit: true } };
    return { state: flagged, say: [{ key: 'flow.lowMood' }, ...currentQuestion(flagged)] };
  }
  if (isMedicalQuestion(safe, language)) {
    const flagged: FlowState = { ...state, flags: { ...state.flags, askedMedical: true } };
    return { state: flagged, say: [{ key: 'flow.medical' }, ...currentQuestion(flagged)] };
  }
  return state.phase === 'confirm' ? hearConfirm(state, text) : hearAnswer(state, text, language);
}
