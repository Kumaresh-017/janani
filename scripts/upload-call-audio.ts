/**
 * Uploads the phone-call clips (lines flagged "call" in content/lines) to the public
 * `call-audio` Storage bucket, where Twilio <Play>s them during reminder and SOS calls.
 *
 *   npm run audio:upload-call            (run npm run audio:gen first: it makes the mp3s)
 *   npm run audio:upload-call -- --dry-run
 *
 * - Source: the cached ElevenLabs mp3 from gen-audio (same voice, no new TTS cost).
 * - Phone audio: mono 8 kHz mp3, 32 kbps, at call-audio/twilio/<lang>/<clipName>.mp3.
 * - These clips contain no personal data: lines with {placeholders} (names) are not uploaded;
 *   calls speak those parts with Twilio <Say>, or play the generic version.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { LINES, REVIEWED_LANGS, STATIC_LINE_IDS, clipName } from '@janani/shared';
import { env } from './lib/db';
import { P, flags, sha256, ttsFromEnv } from './lib/content';

const run = promisify(execFile);
const dry = !!flags().flag('dry-run');
const BUCKET = 'call-audio';

const ttsClient = ttsFromEnv({ requireKey: false });
const voiceOf = (lang: (typeof REVIEWED_LANGS)[number]) => `${ttsClient.models.tts}/${ttsClient.speakerFor(lang)}/1`;
const ids = STATIC_LINE_IDS.filter((id) => LINES[id]!.call);

const jobs = REVIEWED_LANGS.flatMap((lang) => ids.map((id) => {
  const text = LINES[id]![lang]!;
  return {
    lang, id,
    cache: join(P.audioCache, lang, `${sha256(`${voiceOf(lang)}\n${lang}\n${text}`)}.mp3`),
    key: `twilio/${lang}/${clipName(id)}.mp3`,
  };
}));
const missing = jobs.filter((j) => !existsSync(j.cache));
console.log(`${jobs.length} call clips (${ids.join(', ')}) in ${REVIEWED_LANGS.length} languages; ${missing.length} not generated yet`);
if (missing.length) {
  for (const m of missing.slice(0, 5)) console.error(`  missing ${m.lang}/${m.id}`);
  console.error('run npm run audio:gen first');
  process.exit(1);
}
if (dry) process.exit(0);

const db = createClient(env('SUPABASE_URL', { required: true }), env('SUPABASE_SERVICE_ROLE_KEY', { required: true }), {
  auth: { persistSession: false },
});
const tmp = join(P.audioCache, 'twilio');
mkdirSync(tmp, { recursive: true });

for (const j of jobs) {
  const out = join(tmp, `${j.lang}-${clipName(j.id)}.mp3`);
  await run('ffmpeg', ['-v', 'error', '-y', '-i', j.cache, '-ac', '1', '-ar', '8000', '-c:a', 'libmp3lame', '-b:a', '32k', out]);
  const { error } = await db.storage.from(BUCKET).upload(j.key, readFileSync(out), { contentType: 'audio/mpeg', upsert: true });
  if (error) { console.error(`  ✗ ${j.key}: ${error.message}`); process.exit(1); }
}
const { data } = db.storage.from(BUCKET).getPublicUrl(jobs[0]!.key);
console.log(`uploaded ${jobs.length} clips, e.g. ${data.publicUrl}`);
