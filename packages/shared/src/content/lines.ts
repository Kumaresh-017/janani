import { contentLang, LANGS, REVIEWED_LANGS, type LangCode, type ReviewedLang } from '../langs';
import aid from '../../../../content/lines/aid.json';
import ask from '../../../../content/lines/ask.json';
import chat from '../../../../content/lines/chat.json';
import checkin from '../../../../content/lines/checkin.json';
import common from '../../../../content/lines/common.json';
import consent from '../../../../content/lines/consent.json';
import danger from '../../../../content/lines/danger.json';
import faq from '../../../../content/lines/faq.json';
import home from '../../../../content/lines/home.json';
import lang from '../../../../content/lines/lang.json';
import money from '../../../../content/lines/money.json';
import onboarding from '../../../../content/lines/onboarding.json';
import plan from '../../../../content/lines/plan.json';
import remind from '../../../../content/lines/remind.json';
import sos from '../../../../content/lines/sos.json';
import ui from '../../../../content/lines/ui.json';
import weeks from '../../../../content/lines/weeks.json';

/**
 * Every line Janani speaks, in the 5 supported languages: Kannada, Tamil, Hindi, Marathi, and English
 * (content/lines/*.json).
 *
 * Rules (docs/architecture.md §5 "Spoken, not written"):
 * - written the way a neighbour talks: everyday words, short sentences, loanwords people use
 * - a line with {placeholders} is spoken live (cached); every other line can be pre-generated
 *   and bundled in the app so it plays offline
 */
export type LineEntry = Partial<Record<ReviewedLang, string>> & {
  /** For translators and reviewers: who hears it, when, tone. Never spoken. */
  note?: string;
  /** On the finale demo path: reviewed and checked first. */
  demo?: boolean;
  /** Safety content (first aid, danger): needs a health worker's sign-off, not only a language check. */
  medical?: boolean;
  /** Also used as a Twilio phone-call clip (8 kHz). */
  call?: boolean;
};

export type LineGroup =
  | 'aid' | 'ask' | 'chat' | 'checkin' | 'common' | 'consent' | 'danger' | 'faq'
  | 'home' | 'lang' | 'money' | 'onboarding' | 'plan' | 'remind' | 'sos' | 'ui' | 'weeks';

const FILES: Record<LineGroup, Record<string, LineEntry>> = {
  aid, ask, chat, checkin, common, consent, danger, faq, home, lang, money, onboarding, plan, remind, sos, ui, weeks,
};

/** id → line, all groups merged. Ids are unique across files (checked by tests). */
export const LINES: Readonly<Record<string, LineEntry>> = Object.assign({}, ...Object.values(FILES));

/** id → its group (file). */
export const LINE_GROUP: Readonly<Record<string, LineGroup>> = Object.fromEntries(
  (Object.entries(FILES) as [LineGroup, Record<string, LineEntry>][]).flatMap(([g, lines]) => Object.keys(lines).map((id) => [id, g])),
);

export const LINE_FILES = FILES;

const VAR = /\{(\w+)\}/g;

/** Placeholder names in a text: "Hello {name}" → ["name"]. */
export function lineVars(text: string): string[] {
  return [...text.matchAll(VAR)].map((m) => m[1]!);
}

/** Lines with no placeholders are pre-generated and bundled. */
export function isStaticLine(id: string): boolean {
  const en = LINES[id]?.en;
  return en !== undefined && lineVars(en).length === 0;
}

/** Ids of every line with pre-generated, bundled audio. */
export const STATIC_LINE_IDS: readonly string[] = Object.keys(LINES).filter(isStaticLine);

/**
 * File name (no extension) of a bundled clip. Android turns asset paths into resource names,
 * which allow only a-z, 0-9 and _.
 */
export function clipName(id: string): string {
  return id.toLowerCase().replace(/[^a-z0-9]/g, '_');
}

/** Machine-translated lines for the 17 other languages, registered by the app when needed. */
const GENERATED: Partial<Record<LangCode, Record<string, string>>> = {};
export function registerGeneratedLines(lang: LangCode, lines: Record<string, string>): void {
  GENERATED[lang] = lines;
}

export type ResolvedLine = {
  text: string;
  /** Language the text is actually in (a fallback when hers has no text for this line). */
  lang: LangCode;
  /** Machine translation, not yet reviewed. */
  machine: boolean;
};

/**
 * Text of a line for her language, with fallbacks:
 * her reviewed language → her generated (machine) language → her content-fallback language → English.
 */
export function resolveLine(id: string, lang: LangCode, params?: Record<string, string | number>): ResolvedLine | null {
  const entry = LINES[id];
  if (!entry) return null;
  let out: ResolvedLine | null = null;
  if ((REVIEWED_LANGS as readonly string[]).includes(lang) && entry[lang as ReviewedLang]) {
    out = { text: entry[lang as ReviewedLang]!, lang, machine: false };
  } else if (GENERATED[lang]?.[id]) {
    out = { text: GENERATED[lang]![id]!, lang, machine: true };
  } else {
    const fb = contentLang(lang);
    if (entry[fb]) out = { text: entry[fb]!, lang: fb, machine: false };
    else if (entry.en) out = { text: entry.en, lang: 'en', machine: false };
  }
  if (!out) return null;
  if (params) out = { ...out, text: fill(out.text, params) };
  return out;
}

export function fill(text: string, params: Record<string, string | number>): string {
  return text.replace(VAR, (m, k: string) => (k in params ? String(params[k]) : m));
}

/** Week guide line id for a gestational week (4–40; later weeks reuse 40). */
export function weekLineId(week: number): string {
  const w = Math.min(40, Math.max(4, Math.floor(week)));
  return `week.${w}`;
}

/** Monthly tip line id (months 1–9). */
export function monthTipId(month: number): string {
  return `week.tip.m${Math.min(9, Math.max(1, Math.floor(month)))}`;
}

/** Spoken name of a language tile, and which voice speaks it (tiles speak their own names). */
export function tileVoice(code: LangCode): { text: string; voiceLang: LangCode } {
  const meta = LANGS[code];
  return { text: meta.native, voiceLang: code };
}
