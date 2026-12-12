/**
 * Review sheets for native speakers and health workers: one CSV per language.
 *
 *   npm run content:review                        write content/review/<lang>.csv for the 5 languages
 *   npm run content:review -- export --lang ta    one language (or a generated one, e.g. --lang as)
 *   npm run content:review -- import ta --by "Selvi"   read the filled sheet back
 *   npm run content:review -- status              what is reviewed, what is pending
 *
 * Reviewer columns (the rest are filled in by this script):
 *   ok         y = the text is right as it is
 *   fix        the corrected text (keep every {placeholder} exactly as written)
 *   health_ok  y = a doctor / ANM / health worker checked it (needed for lines flagged "medical")
 *   comment    anything else
 *
 * A fix is written into content/lines/<group>.json (or content/generated/<lang>.json); the next
 * `npm run audio:gen` re-records only the lines whose text changed.
 * Sign-offs are kept in content/review/status.json against a hash of the text, so editing a
 * line later shows it as "changed since review" again.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  LANGS, LINE_GROUP, REVIEWED_LANGS, lineVars, textHash, type LangCode, type LineEntry, type ReviewedLang,
} from '@janani/shared';
import {
  P, csvObjects, flags, loadLineFiles, parseLangs, readJson, toCsv, writeJson, writeLineFile, writeText,
} from './lib/content';

type Signoff = { text?: string; health?: string; by?: string; at: string; comment?: string };
type Status = Record<string, Record<string, Signoff>>;
type Generated = { lines: Record<string, string>; src: Record<string, string>; model?: string; at?: string };

const COLUMNS = ['id', 'group', 'flags', 'status', 'note', 'english', 'text', 'ok', 'fix', 'health_ok', 'comment'] as const;
const YES = new Set(['y', 'yes', 'ok', '1', 'true', '✓', '✔', 'ஆம்', 'हाँ', 'हां', 'हो', 'હા']);

const { flag, rest } = flags();
const cmd = rest[0] ?? 'export';
const status = readJson<Status>(P.reviewStatus, {});
const generatedPath = (lang: LangCode) => join(P.generated, `${lang}.json`);
const isReviewed = (lang: LangCode): lang is ReviewedLang => (REVIEWED_LANGS as readonly string[]).includes(lang);

/** Current text of every line in a language (reviewed file, or the machine translations). */
function textsFor(lang: LangCode, files = loadLineFiles()): Map<string, { text: string; entry: LineEntry }> {
  const out = new Map<string, { text: string; entry: LineEntry }>();
  const gen = isReviewed(lang) ? null : readJson<Generated | null>(generatedPath(lang), null);
  if (!isReviewed(lang) && !gen) throw new Error(`no lines for ${lang}: run npm run content:translate first`);
  for (const lines of Object.values(files)) {
    for (const [id, entry] of Object.entries(lines)) {
      const text = isReviewed(lang) ? entry[lang] : gen!.lines[id];
      if (text) out.set(id, { text, entry });
    }
  }
  return out;
}

function lineStatus(lang: LangCode, id: string, text: string, entry: LineEntry): string {
  const s = status[lang]?.[id];
  const h = textHash(text);
  const parts: string[] = [];
  if (!s?.text) parts.push(isReviewed(lang) ? 'to review' : 'machine, to review');
  else parts.push(s.text === h ? 'reviewed' : 'changed since review');
  if (entry.medical) parts.push(s?.health === h ? 'health ok' : 'needs health check');
  return parts.join('; ');
}

function exportSheet(lang: LangCode): void {
  const rows = [...textsFor(lang)].map(([id, { text, entry }]) => ({ id, text, entry }));
  // demo path first, then safety content, then the rest (file order within each)
  const rank = (e: LineEntry) => (e.demo ? 0 : e.medical ? 1 : 2);
  rows.sort((a, b) => rank(a.entry) - rank(b.entry));
  const table: string[][] = [[...COLUMNS]];
  for (const { id, text, entry } of rows) {
    const fl = [entry.demo && 'demo', entry.medical && 'medical', entry.call && 'phone-call', lineVars(text).length && 'spoken-live']
      .filter(Boolean).join(' ');
    table.push([id, LINE_GROUP[id] ?? '', fl, lineStatus(lang, id, text, entry), entry.note ?? '', entry.en ?? '', text, '', '', '', '']);
  }
  const path = join(P.review, `${lang}.csv`);
  writeText(path, toCsv(table));
  console.log(`${relative(process.cwd(), path)}: ${rows.length} lines (${LANGS[lang].english})`);
}

function importSheet(lang: LangCode, file: string, by?: string): void {
  if (!existsSync(file)) throw new Error(`no sheet at ${file}`);
  const files = loadLineFiles();
  const texts = textsFor(lang, files);
  const gen = isReviewed(lang) ? null : readJson<Generated>(generatedPath(lang), { lines: {}, src: {} });
  const touched = new Set<string>();
  const now = new Date().toISOString();
  let fixed = 0, approved = 0, health = 0;
  const problems: string[] = [];

  for (const row of csvObjects(readFileSync(file, 'utf8'))) {
    const id = row.id ?? '';
    const cur = texts.get(id);
    if (!cur) { if (id) problems.push(`${id}: not a line any more, skipped`); continue; }
    let text = cur.text;
    const fix = (row.fix ?? '').trim();
    if (fix && fix !== text) {
      const want = lineVars(cur.entry.en ?? '').sort().join(',');
      const got = lineVars(fix).sort().join(',');
      if (want !== got) { problems.push(`${id}: fix has placeholders {${got}} but needs {${want}}, skipped`); continue; }
      if (isReviewed(lang)) {
        const group = LINE_GROUP[id]!;
        files[group][id] = { ...files[group][id], [lang]: fix };
        touched.add(group);
      } else gen!.lines[id] = fix;
      text = fix;
      fixed++;
    }
    const s: Signoff = { ...(status[lang]?.[id] ?? {}), at: now, ...(by ? { by } : {}) };
    if (fix || YES.has((row.ok ?? '').toLowerCase())) { s.text = textHash(text); if (!fix) approved++; }
    if (YES.has((row.health_ok ?? '').toLowerCase())) { s.health = textHash(text); health++; }
    if (row.comment) s.comment = row.comment;
    if (s.text || s.health || s.comment) (status[lang] ??= {})[id] = s;
  }

  for (const g of touched) writeLineFile(g as never, files[g as keyof typeof files]);
  if (gen && fixed) writeJson(generatedPath(lang), gen);
  writeJson(P.reviewStatus, status);
  console.log(`${lang}: ${fixed} fixed, ${approved} approved as they are, ${health} health sign-offs`);
  for (const p of problems) console.warn(`  ! ${p}`);
  if (fixed && isReviewed(lang)) console.log('next: npm run audio:gen  (re-records only the changed lines)');
}

function printStatus(langs: LangCode[]): void {
  for (const lang of langs) {
    let texts: ReturnType<typeof textsFor>;
    try { texts = textsFor(lang); } catch { continue; }
    let reviewed = 0, changed = 0, demoTodo = 0, medTodo = 0;
    for (const [id, { text, entry }] of texts) {
      const s = status[lang]?.[id];
      const h = textHash(text);
      if (s?.text === h) reviewed++;
      else { if (s?.text) changed++; if (entry.demo) demoTodo++; }
      if (entry.medical && s?.health !== h) medTodo++;
    }
    console.log(`${lang.padEnd(4)} ${String(reviewed).padStart(4)}/${texts.size} reviewed · ${changed} changed since review · demo lines to review: ${demoTodo} · health checks to do: ${medTodo}`);
  }
}

const allLangs = Object.keys(LANGS) as LangCode[];
if (cmd === 'export') {
  const langs = parseLangs(flag('lang'), REVIEWED_LANGS);
  for (const l of langs) exportSheet(l);
  printStatus(langs);
} else if (cmd === 'import') {
  const lang = parseLangs(rest[1] ?? flag('lang'), [])[0];
  if (!lang) throw new Error('usage: content:review -- import <lang> [--file sheet.csv] [--by name]');
  const file = typeof flag('file') === 'string' ? (flag('file') as string) : join(P.review, `${lang}.csv`);
  const by = typeof flag('by') === 'string' ? (flag('by') as string) : undefined;
  importSheet(lang, file, by);
  exportSheet(lang); // refresh the status column
} else if (cmd === 'status') {
  printStatus(allLangs.filter((l) => isReviewed(l) || existsSync(generatedPath(l))));
} else {
  throw new Error(`unknown command ${cmd}: use export, import or status`);
}
