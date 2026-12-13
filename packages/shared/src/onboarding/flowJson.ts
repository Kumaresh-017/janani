import rawFlow from '../../../../content/onboarding-flow.json';
import { fill, resolveLine } from '../content/lines';
import type { LangCode } from '../langs';

export type OnboardingTileSpec = {
  key: string;
  label?: string;
  labelLineId?: string;
  sub?: string;
  icon?: string;
  spokenLineId?: string;
};

export type OnboardingResponseSpec = {
  id: string;
  match: Record<string, unknown>;
  sayLineIds?: string[];
  action: string;
  next?: string;
};

export type OnboardingConfirmationSpec = {
  id: string;
  trigger: string;
  lineId: string;
  params?: Record<string, string>;
  listenMs: number;
  onYes: string;
  onSilence: string;
  onNo: string;
  onNoSayLineIds?: string[];
};

export type OnboardingVoiceCheckSpec = {
  enabled: boolean;
  askLineId: string;
  rejectLineId: string;
  onYes: 'proceed';
  onNo: 'go_back';
};

export type OnboardingStepSpec = {
  id: string;
  order: number;
  type: 'info' | 'free_text' | 'number' | 'phone' | 'single_choice' | 'yes_no' | 'yes_no_unsure' | 'media';
  required: boolean;
  confirmModify: boolean;
  saveAs?: { field: string; when: string };
  prompt: {
    lineIds: string[];
    params?: Record<string, string>;
    reaskLineId: string | null;
    explainFirstLineId: string | null;
  };
  input: {
    voice: boolean;
    tiles: OnboardingTileSpec[];
    textField: { enabled: boolean; keyboard?: string; maxLength?: number; placeholder?: string };
    parser?: string;
  };
  responses: OnboardingResponseSpec[];
  confirmations: OnboardingConfirmationSpec[];
  voiceCheck?: OnboardingVoiceCheckSpec;
  edgeCases: { case: string; sayLineIds?: string[]; action: string }[];
  ui: {
    progress: { step: number; total: number };
    avatarMood: string;
    showBack: boolean;
  };
};

export type OnboardingFlowSpec = {
  version: string;
  flow: string;
  defaults: {
    noSpeechMs: number;
    silenceMs: number;
    maxReasks: number;
    afterReasksExhausted: string;
    infoScreenAutoAdvanceMs: number;
    confirm: {
      listenMs: number;
      onSilence: string;
      onYes: string;
      onNo: string;
    };
  };
  lines: Record<string, Partial<Record<LangCode, string>> & { note?: string }>;
  steps: OnboardingStepSpec[];
  openQuestions: string[];
};

export const ONBOARDING_FLOW = rawFlow as unknown as OnboardingFlowSpec;

export function getOnboardingStep(id: string): OnboardingStepSpec | undefined {
  return ONBOARDING_FLOW.steps.find((s) => s.id === id);
}

/**
 * Resolves a spoken/UI line from onboarding-flow.json first, falling back to content/lines/*.json.
 */
export function resolveOnboardingLine(
  id: string,
  lang: LangCode,
  params?: Record<string, string | number>,
): { text: string; lang: LangCode } | null {
  const entry = ONBOARDING_FLOW.lines[id];
  if (entry) {
    const raw = entry[lang] ?? entry.en ?? Object.values(entry).find((v) => typeof v === 'string');
    if (raw) {
      const resolvedLang: LangCode = entry[lang] ? lang : entry.en ? 'en' : lang;
      return { text: params ? fill(raw, params) : raw, lang: resolvedLang };
    }
  }
  const fallback = resolveLine(id, lang, params);
  return fallback ? { text: fallback.text, lang: fallback.lang } : null;
}
