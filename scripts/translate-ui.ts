/**
 * Machine-translates every spoken line into the languages without hand-written text
 * (all of LANGS except the 5 reviewed ones), using Google Translate (with Claude fallback).
 *
 *   npm run content:translate -- --dry-run         characters and cost, no calls
 *   npm run content:translate                      translate new or changed lines
 *   npm run content:translate -- --lang as,bn --only 'sos.*'
 *
 * - Output: content/generated/<lang>.json = { lines: {id: text}, src: {id: hash of the English} }.
 *   Only lines whose English changed since the last run are sent again, and lines a reviewer
 *   fixed or approved (content/review/status.json) are never overwritten.
 * - These lines are flagged machine-translated in the app (resolveLine → machine: true) and
 *   spoken with the phone's own voice; a line that fails the checks below is left out, so the
 *   app falls back to the language's content language (e.g. Hindi), never to a wrong text.
 * - Checks: every {placeholder} must survive translation unchanged.
 * - Several lines go in one request (one per line, under the 2,000-character limit); if the
 *   line count comes back different, that batch is retried one line at a time.
 */
import { join } from 'node:path';
import {
  LANGS, LINES, REVIEWED_LANGS, lineVars, textHash, type LangCode,
} from '@janani/shared';
import { TRANSLATE_MAX_CHARS } from '../apps/api/src/services/elevenlabs';
import { createTranslator } from '../apps/api/src/services/translate';
import { makeClaude } from '../apps/api/src/services/claude';
import { env } from './lib/db';
import {
  P, flags, idMatcher, pacer, parseLangs, readJson, whileBusy, writeJson,
} from './lib/content';

type Generated = { lines: Record<string, string>; src: Record<string, string>; model?: string; at?: string };
type Status = Record<string, Record<string, { text?: string }>>;

const OTHER = (Object.keys(LANGS) as LangCode[]).filter((l) => !(REVIEWED_LANGS as readonly string[]).includes(l));
const args = flags();
const dry = !!args.flag('dry-run');
const langs = parseLangs(args.flag('lang'), OTHER);
for (const l of langs) if (!OTHER.includes(l)) throw new Error(`${l} has hand-written lines: edit content/lines instead`);
const only = idMatcher(args.flag('only'));
const googleApiKey = env('GOOGLE_TRANSLATE_API_KEY') || undefined;
const claude = makeClaude(env('ANTHROPIC_API_KEY'), env('ANTHROPIC_MODEL') || 'claude-opus-5-5');
const translator = createTranslator({ googleApiKey, claude });
const model = googleApiKey ? 'google-translate-v2' : 'google-translate-gtx';
const status = readJson<Status>(P.reviewStatus, {});
const pace = pacer(50);

const path = (l: LangCode) => join(P.generated, `${l}.json`);
const ids = Object.keys(LINES).filter((id) => only(id) && LINES[id]!.en);

type Plan = { lang: LangCode; todo: string[]; chars: number; gen: Generated };
const plans: Plan[] = langs.map((lang) => {
  const gen = readJson<Generated>(path(lang), { lines: {}, src: {} });
  const todo = ids.filter((id) => {
    const reviewed = gen.lines[id] && status[lang]?.[id]?.text === textHash(gen.lines[id]!);
    return !reviewed && gen.src[id] !== textHash(LINES[id]!.en!);
  });
  return { lang, todo, gen, chars: todo.reduce((n, id) => n + LINES[id]!.en!.length, 0) };
});

const total = plans.reduce((n, p) => n + p.chars, 0);
console.log(`model: ${model} · from English · ${langs.length} languages`);
for (const p of plans) console.log(`  ${p.lang.padEnd(4)} ${LANGS[p.lang].english.padEnd(10)} ${String(p.todo.length).padStart(4)} lines to translate (${p.chars} chars)`);
console.log(`total: ${total} characters`);
if (dry) process.exit(0);

const sameVars = (en: string, out: string) => lineVars(en).sort().join(',') === lineVars(out).sort().join(',');

/** Groups of ids whose English, one per line, fits in one request. */
function batches(todo: string[]): string[][] {
  const out: string[][] = [];
  let cur: string[] = [];
  let len = 0;
  for (const id of todo) {
    const t = LINES[id]!.en!;
    if (cur.length && (len + t.length + 1 > TRANSLATE_MAX_CHARS - 200 || cur.length >= 20)) { out.push(cur); cur = []; len = 0; }
    cur.push(id);
    len += t.length + 1;
  }
  if (cur.length) out.push(cur);
  return out;
}

const tr = (text: string, to: LangCode) => whileBusy(async () => { await pace(); return translator(text, 'en', to); });

let failed = 0;
for (const p of plans) {
  if (!p.todo.length) continue;
  let ok = 0;
  const dropped: string[] = [];
  const keep = (id: string, text: string) => {
    const en = LINES[id]!.en!;
    const t = text.trim();
    if (!t || !sameVars(en, t)) { dropped.push(id); delete p.gen.lines[id]; return; }
    p.gen.lines[id] = t;
    p.gen.src[id] = textHash(en);
    ok++;
  };
  for (const batch of batches(p.todo)) {
    try {
      const out = (await tr(batch.map((id) => LINES[id]!.en!).join('\n'), p.lang)).split('\n').map((s) => s.trim()).filter(Boolean);
      if (out.length === batch.length) batch.forEach((id, i) => keep(id, out[i]!));
      else for (const id of batch) keep(id, await tr(LINES[id]!.en!, p.lang));
    } catch (e) {
      const err = e as { code?: string; message?: string };
      console.error(`  ✗ ${p.lang}: ${err.code ?? ''} ${err.message ?? e}`);
      failed++;
      if (err.code === 'upstream_auth' || err.code === 'not_configured' || err.code === 'upstream_no_credit') process.exit(1);
    }
    writeJson(path(p.lang), { ...p.gen, model, at: new Date().toISOString() });
  }
  console.log(`  ${p.lang}: ${ok} translated${dropped.length ? `, ${dropped.length} left out (placeholders lost): ${dropped.slice(0, 5).join(', ')}${dropped.length > 5 ? '…' : ''}` : ''}`);
}
if (failed) process.exit(1);
