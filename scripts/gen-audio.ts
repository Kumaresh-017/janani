/**
 * Pre-generates the audio for every static spoken line (content/lines/*.json) in the 5 reviewed
 * languages, plus the language tiles, and writes the app's clip manifest.
 *
 *   npm run audio:gen -- --dry-run              what would be generated, and the cost
 *   npm run audio:gen                           generate whatever changed
 *   npm run audio:gen -- --lang ta --only 'sos.*,aid.*'
 *   npm run audio:gen -- --force                ignore the mp3 cache (pays again)
 *
 * - Voice: SARVAM_TTS_MODEL / SARVAM_TTS_SPEAKER (+ SARVAM_TTS_SPEAKER_BY_LANG), normal pace.
 * - Only changed lines cost money: raw mp3s are cached in content/.audio-cache by
 *   sha256(voice, language, text), so a re-run after a review re-records only edited lines.
 * - Clips are AAC m4a, mono 22 kHz 32 kbps, with silence trimmed at both ends, in
 *   apps/mobile/assets/audio/<lang>/<clipName>.m4a (tiles in .../tiles/).
 * - content/audio-manifest.json records the text hash of each clip; the app skips a clip whose
 *   text has changed since (it speaks the new text live instead), and tests check completeness.
 * - Lines with {placeholders} are never pre-generated: the app speaks them live.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import {
  LANGS, LINES, REVIEWED_LANGS, STATIC_LINE_IDS, clipName, textHash, tileVoice, type LangCode, type ReviewedLang,
} from '@janani/shared';
import {
  P, flags, idMatcher, pacer, parseLangs, pool, readJson, rupees, sha256, ttsFromEnv, whileBusy, writeJson, writeText,
} from './lib/content';

const run = promisify(execFile);
const PACE = 1;

export type AudioManifest = {
  /** lang → line id → textHash(text) and the voice it was made with ("<model>/<speaker>/<pace>"). */
  clips: Record<string, Record<string, { hash: string; voice: string }>>;
  /** tile language → the text spoken, its voice language and hash. */
  tiles: Record<string, { hash: string; voiceLang: LangCode; voice: string }>;
};

type Job = {
  kind: 'line' | 'tile';
  /** Line id, or the tile's language code. */
  id: string;
  /** Folder (lang, or 'tiles'). */
  folder: string;
  voiceLang: LangCode;
  voice: string;
  text: string;
  hash: string;
  out: string;
  cache: string;
};

const args = flags();
const dry = !!args.flag('dry-run');
const force = !!args.flag('force');
const langs = parseLangs(args.flag('lang'), REVIEWED_LANGS) as ReviewedLang[];
for (const l of langs) if (!(REVIEWED_LANGS as readonly string[]).includes(l)) throw new Error(`${l} is not a reviewed language: its lines use the phone's voice`);
const onlyArg = args.flag('only');
const only = idMatcher(onlyArg);
const withTiles = !args.flag('no-tiles') && (onlyArg === undefined || only('tile.ta'));
const partial = args.flag('lang') !== undefined || onlyArg !== undefined;

const ttsClient = ttsFromEnv({ requireKey: !dry });
const model = ttsClient.models.tts;
const voiceOf = (lang: LangCode) => `${model}/${ttsClient.speakerFor(lang)}/${PACE}`;

const manifest = readJson<AudioManifest>(P.audioManifestJson, { clips: {}, tiles: {} });

// ── what should exist ──
const jobs: Job[] = [];
for (const lang of langs) {
  const voice = voiceOf(lang);
  for (const id of STATIC_LINE_IDS) {
    if (!only(id)) continue;
    const text = LINES[id]![lang]!;
    jobs.push({
      kind: 'line', id, folder: lang, voiceLang: lang, voice, text, hash: textHash(text),
      out: join(P.mobileAudio, lang, `${clipName(id)}.m4a`),
      cache: join(P.audioCache, lang, `${sha256(`${voice}\n${lang}\n${text}`)}.mp3`),
    });
  }
}
if (withTiles) {
  for (const code of Object.keys(LANGS) as LangCode[]) {
    const { text, voiceLang } = tileVoice(code);
    const voice = voiceOf(voiceLang);
    jobs.push({
      kind: 'tile', id: code, folder: 'tiles', voiceLang, voice, text, hash: textHash(text),
      out: join(P.mobileAudio, 'tiles', `${clipName(code)}.m4a`),
      cache: join(P.audioCache, voiceLang, `${sha256(`${voice}\n${voiceLang}\n${text}`)}.mp3`),
    });
  }
}

const fresh = (j: Job) => {
  if (force || !existsSync(j.out)) return false;
  const m = j.kind === 'tile' ? manifest.tiles[j.id] : manifest.clips[j.folder]?.[j.id];
  return m?.hash === j.hash && m.voice === j.voice;
};
const todo = jobs.filter((j) => !fresh(j));
const needTts = todo.filter((j) => force || !existsSync(j.cache));
const ttsChars = needTts.reduce((n, j) => n + j.text.length, 0);

// ── report ──
console.log(`voice: ${model} · ${[...new Set(langs.map((l) => ttsClient.speakerFor(l)))].join(', ')} · pace ${PACE}`);
const byFolder = new Map<string, { total: number; todo: number; tts: number; chars: number }>();
for (const j of jobs) {
  const r = byFolder.get(j.folder) ?? { total: 0, todo: 0, tts: 0, chars: 0 };
  r.total++;
  if (todo.includes(j)) r.todo++;
  if (needTts.includes(j)) { r.tts++; r.chars += j.text.length; }
  byFolder.set(j.folder, r);
}
for (const [f, r] of byFolder) {
  console.log(`  ${f.padEnd(6)} ${String(r.total).padStart(4)} clips · ${String(r.total - r.todo).padStart(4)} up to date · ${String(r.tts).padStart(4)} to record (${r.chars} chars)`);
}
console.log(`to record: ${needTts.length} clips, ${ttsChars} characters ≈ ${rupees(ttsChars, model)}; re-encode only: ${todo.length - needTts.length}`);

if (dry) process.exit(0);

// ── generate ──
const TRIM = [
  'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05',
  'areverse',
  'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.08',
  'areverse',
].join(',');

async function encode(src: string, out: string): Promise<void> {
  mkdirSync(dirname(out), { recursive: true });
  await run('ffmpeg', ['-v', 'error', '-y', '-i', src, '-af', TRIM, '-ac', '1', '-ar', '22050', '-c:a', 'aac', '-b:a', '32k', '-movflags', '+faststart', out]);
}

const failures: { id: string; folder: string; error: string }[] = [];
let done = 0;
let streak = 0;
let aborted = false;

const save = () => writeJson(P.audioManifestJson, manifest);
const pace = pacer(90); // Sarvam allows 150 TTS calls a minute; stay well under it

await pool(todo, 3, async (j) => {
  if (aborted) return;
  try {
    if (force || !existsSync(j.cache)) {
      const mp3 = await whileBusy(async () => { await pace(); return ttsClient.tts(j.text, j.voiceLang, { pace: PACE }); });
      mkdirSync(dirname(j.cache), { recursive: true });
      writeFileSync(j.cache, mp3);
    }
    await encode(j.cache, j.out);
    if (j.kind === 'tile') manifest.tiles[j.id] = { hash: j.hash, voiceLang: j.voiceLang, voice: j.voice };
    else (manifest.clips[j.folder] ??= {})[j.id] = { hash: j.hash, voice: j.voice };
    streak = 0;
  } catch (e) {
    const err = e as { code?: string; message?: string; statusCode?: number };
    failures.push({ id: j.id, folder: j.folder, error: `${err.statusCode ?? ''} ${err.code ?? ''} ${err.message ?? e}`.trim() });
    if (err.code === 'upstream_no_credit' && !aborted) { aborted = true; console.error('Sarvam account is out of credit: top up at dashboard.sarvam.ai, then run npm run audio:gen again (it resumes).'); }
    else if (++streak >= 5) { aborted = true; console.error('5 failures in a row: stopping (out of Sarvam credit, or the network is down?)'); }
  }
  if (++done % 50 === 0) { save(); console.log(`  ${done}/${todo.length}`); }
});

// ── prune clips for lines that no longer exist (full runs only) ──
if (!partial) {
  for (const lang of langs) {
    const want = new Set(STATIC_LINE_IDS);
    for (const id of Object.keys(manifest.clips[lang] ?? {})) if (!want.has(id)) delete manifest.clips[lang]![id];
    const files = new Set(STATIC_LINE_IDS.map((id) => `${clipName(id)}.m4a`));
    const dir = join(P.mobileAudio, lang);
    if (existsSync(dir)) for (const f of readdirSync(dir)) if (!files.has(f)) unlinkSync(join(dir, f));
  }
}
save();
writeManifestTs(manifest);

console.log(`done: ${done - failures.length} clips made, ${failures.length} failed`);
if (failures.length) {
  writeJson(join(P.logs, 'audio-gen-failures.json'), failures);
  for (const f of failures.slice(0, 10)) console.error(`  ✗ ${f.folder}/${f.id}: ${f.error}`);
  console.error(`full list: ${relative(process.cwd(), join(P.logs, 'audio-gen-failures.json'))}`);
  process.exit(1);
}

/** The app's manifest: static require()s so Metro bundles every clip. */
function writeManifestTs(m: AudioManifest): void {
  const rel = (p: string) => `../../${relative(join(P.mobileAudio, '..', '..'), p).split('\\').join('/')}`;
  const lines: string[] = [];
  lines.push('// Generated by scripts/gen-audio.ts. Do not edit: run `npm run audio:gen`.');
  lines.push('// lang → line id → bundled clip and the hash of the exact text it says.');
  lines.push('/* eslint-disable @typescript-eslint/no-require-imports */');
  lines.push('');
  lines.push('export type Clip = { file: number; hash: string };');
  lines.push('');
  lines.push('export const CLIPS: Record<string, Record<string, Clip>> = {');
  for (const lang of Object.keys(m.clips).sort()) {
    lines.push(`  ${JSON.stringify(lang)}: {`);
    for (const id of Object.keys(m.clips[lang]!).sort()) {
      const file = join(P.mobileAudio, lang, `${clipName(id)}.m4a`);
      if (!existsSync(file)) continue;
      lines.push(`    ${JSON.stringify(id)}: { file: require(${JSON.stringify(rel(file))}), hash: ${JSON.stringify(m.clips[lang]![id]!.hash)} },`);
    }
    lines.push('  },');
  }
  lines.push('};');
  lines.push('');
  lines.push('/** Language tiles: each says its own name (a Hindi voice for languages Sarvam cannot speak). */');
  lines.push('export const TILE_CLIPS: Record<string, Clip> = {');
  for (const code of Object.keys(m.tiles).sort()) {
    const file = join(P.mobileAudio, 'tiles', `${clipName(code)}.m4a`);
    if (!existsSync(file)) continue;
    lines.push(`  ${JSON.stringify(code)}: { file: require(${JSON.stringify(rel(file))}), hash: ${JSON.stringify(m.tiles[code]!.hash)} },`);
  }
  lines.push('};');
  writeText(P.mobileManifestTs, `${lines.join('\n')}\n`);
}
