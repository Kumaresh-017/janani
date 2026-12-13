/**
 * Helpers for the content scripts (gen-audio, review-sheets, translate-ui, upload-call-audio).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { LANGS, LINE_FILES, type LangCode, type LineEntry, type LineGroup } from '@janani/shared';
import { ElevenLabsClient } from '../../apps/api/src/services/elevenlabs';
import { parseSpeakerMap, SarvamClient } from '../../apps/api/src/services/sarvam';
import { env } from './db';

export const ROOT = join(import.meta.dirname, '..', '..');
export const P = {
  lines: join(ROOT, 'content', 'lines'),
  generated: join(ROOT, 'content', 'generated'),
  review: join(ROOT, 'content', 'review'),
  reviewStatus: join(ROOT, 'content', 'review', 'status.json'),
  audioCache: join(ROOT, 'content', '.audio-cache'),
  audioManifestJson: join(ROOT, 'content', 'audio-manifest.json'),
  mobileAudio: join(ROOT, 'apps', 'mobile', 'assets', 'audio'),
  mobileManifestTs: join(ROOT, 'apps', 'mobile', 'src', 'voice', 'audioManifest.generated.ts'),
  logs: join(ROOT, 'logs'),
};

export const sha256 = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');

export function readJson<T>(path: string, fallback: T): T {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : fallback;
}

export function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

export function writeJson(path: string, value: unknown): void {
  writeText(path, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Write a content/lines file in its hand-edited style: short entries on one line,
 * longer ones with one key per line, so review imports give small diffs.
 */
export function writeLineFile(group: LineGroup, lines: Record<string, LineEntry>): void {
  const out = Object.entries(lines).map(([id, e]) => {
    const one = `  ${JSON.stringify(id)}: { ${Object.entries(e).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ')} }`;
    if (one.length <= 170) return one;
    const keys = Object.entries(e).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
    return `  ${JSON.stringify(id)}: {\n${keys.join(',\n')}\n  }`;
  });
  writeText(join(P.lines, `${group}.json`), `{\n${out.join(',\n')}\n}\n`);
}

/** Fresh copy of every line file from disk (LINE_FILES is the copy loaded at start-up). */
export function loadLineFiles(): Record<LineGroup, Record<string, LineEntry>> {
  const out = {} as Record<LineGroup, Record<string, LineEntry>>;
  for (const g of Object.keys(LINE_FILES) as LineGroup[]) out[g] = readJson(join(P.lines, `${g}.json`), {});
  return out;
}

// ── CSV (RFC 4180), UTF-8 with BOM so Excel and Google Sheets open Indic text correctly ──

export function toCsv(rows: string[][]): string {
  const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return `﻿${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

export function parseCsv(text: string): string[][] {
  const s = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

/** CSV rows → objects keyed by the header row. */
export function csvObjects(text: string): Record<string, string>[] {
  const [head, ...rows] = parseCsv(text);
  if (!head) return [];
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

// ── Sarvam ──

/** Prefer ElevenLabs when configured (ELEVENLABS_API_KEY), falling back to Sarvam. */
export function ttsFromEnv(opts: { requireKey?: boolean } = {}): ElevenLabsClient | SarvamClient {
  const elKey = env('ELEVENLABS_API_KEY');
  if (elKey || !env('SARVAM_API_KEY')) {
    return new ElevenLabsClient({
      apiKey: elKey || env('ELEVENLABS_API_KEY', { required: opts.requireKey ?? true }),
      sttModel: env('ELEVENLABS_STT_MODEL') || 'scribe_v2',
      ttsModel: env('ELEVENLABS_TTS_MODEL') || 'eleven_flash_v2_5',
      voiceId: env('ELEVENLABS_VOICE_ID') || 'EXAVITQu4vr4xnSDxMaL',
      voiceByLang: parseSpeakerMap(env('ELEVENLABS_VOICE_BY_LANG').split(',').map((s) => s.trim()).filter(Boolean)),
      retryDelayMs: 2000,
    });
  }
  return sarvamFromEnv(opts);
}

/** A dry run needs the models and voices but no key (calls would fail with not_configured). */
export function sarvamFromEnv(opts: { requireKey?: boolean } = {}): SarvamClient {
  return new SarvamClient({
    apiKey: env('SARVAM_API_KEY', { required: opts.requireKey ?? true }),
    sttModel: env('SARVAM_STT_MODEL') || 'saaras:v3',
    ttsModel: env('SARVAM_TTS_MODEL') || 'bulbul:v4-flash',
    speaker: env('SARVAM_TTS_SPEAKER') || 'roopa_hi_companion',
    speakerByLang: parseSpeakerMap(env('SARVAM_TTS_SPEAKER_BY_LANG').split(',').map((s) => s.trim()).filter(Boolean)),
    translateModel: env('SARVAM_TRANSLATE_MODEL') || 'sarvam-translate:v1',
    retryDelayMs: 2000,
  });
}

/** Rupees per 1,000 characters (Sarvam price list, 2026-12). */
export const PRICE_PER_1K: Record<string, number> = {
  'bulbul:v4-flash': 2, 'bulbul:v3': 3, 'bulbul:v2': 1.5, 'sarvam-translate:v1': 2, 'mayura:v1': 2,
};
export const rupees = (chars: number, model: string) => `₹${((chars / 1000) * (PRICE_PER_1K[model] ?? 3)).toFixed(0)}`;

/** Spaces out calls to at most `perMinute` (Sarvam: TTS/STT 150, translate 60 per minute). */
export function pacer(perMinute: number): () => Promise<void> {
  const gap = 60_000 / perMinute;
  let next = 0;
  return async () => {
    const now = Date.now();
    const at = Math.max(now, next);
    next = at + gap;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retry a Sarvam call while it is rate limited or busy (503 upstream_busy), with growing waits. */
export async function whileBusy<T>(fn: () => Promise<T>, waitsMs = [15_000, 30_000, 60_000, 90_000]): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const code = (e as { code?: string }).code;
      if ((code !== 'upstream_busy' && code !== 'upstream_timeout') || i >= waitsMs.length) throw e;
      await sleep(waitsMs[i]!);
    }
  }
}

/** Run tasks with at most `n` in flight. */
export async function pool<T>(items: readonly T[], n: number, fn: (item: T, i: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i]!, i);
    }
  }));
}

/** Simple command-line flags: --name value, --flag. */
export function flags(argv = process.argv.slice(2)) {
  const out: Record<string, string | true> = {};
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith('--')) { rest.push(a); continue; }
    const [k, v] = a.slice(2).split('=', 2) as [string, string | undefined];
    if (v !== undefined) out[k] = v;
    else if (argv[i + 1] && !argv[i + 1]!.startsWith('--')) out[k] = argv[++i]!;
    else out[k] = true;
  }
  return { flag: (k: string) => out[k], rest };
}

/** "ta,hi" → validated language codes. */
export function parseLangs(v: string | true | undefined, all: readonly LangCode[]): LangCode[] {
  if (v === undefined || v === true) return [...all];
  const want = v.split(',').map((s) => s.trim()).filter(Boolean);
  for (const l of want) if (!(l in LANGS)) throw new Error(`unknown language: ${l}`);
  return want as LangCode[];
}

/** "sos.*,onb.intro" → id matcher. */
export function idMatcher(v: string | true | undefined): (id: string) => boolean {
  if (v === undefined || v === true) return () => true;
  const res = v.split(',').map((p) => new RegExp(`^${p.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`));
  return (id) => res.some((r) => r.test(id));
}
