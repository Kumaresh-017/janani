/**
 * Live voice round trip against real Sarvam + Supabase Storage (costs a few paise of Sarvam credit):
 *   Tamil text → Sarvam voice → m4a "recording" → /stt logic → translate ta→hi → cached Hindi audio
 * Uses the same services the API routes use. Writes the audio to logs/roundtrip/.
 *   npm run voice:roundtrip
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSafety } from '@janani/shared';
import { loadConfig } from '../src/env.js';
import { adminClient } from '../src/lib/supabase.js';
import { parseSpeakerMap, SarvamClient } from '../src/services/sarvam.js';
import { makeTtsCache, supabaseBlobStore } from '../src/services/ttsCache.js';

const { config } = loadConfig();
const db = adminClient(config);
if (!db || !config.SARVAM_API_KEY) throw new Error('needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SARVAM_API_KEY in .env');

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../../logs/roundtrip');
mkdirSync(out, { recursive: true });

const sarvam = new SarvamClient({
  apiKey: config.SARVAM_API_KEY, sttModel: config.SARVAM_STT_MODEL, ttsModel: config.SARVAM_TTS_MODEL,
  speaker: config.SARVAM_TTS_SPEAKER, speakerByLang: parseSpeakerMap(config.SARVAM_TTS_SPEAKER_BY_LANG),
  translateModel: config.SARVAM_TRANSLATE_MODEL,
});
const tts = makeTtsCache(supabaseBlobStore(db, 'tts'), (k) => sarvam.tts(k.text, k.lang, { pace: k.pace }));
const t = () => performance.now();
const ms = (a: number) => `${Math.round(performance.now() - a)} ms`;

console.log(`models: stt ${config.SARVAM_STT_MODEL} · tts ${config.SARVAM_TTS_MODEL} (${config.SARVAM_TTS_SPEAKER || 'default voice'}) · translate ${config.SARVAM_TRANSLATE_MODEL}`);

// 1. The "mother" speaks Tamil: make a real m4a, as the phone's recorder would.
const said = 'காலைல இருந்து ரொம்ப தலை வலிக்குது, கால் வீங்கிருக்கு';
let a = t();
const spoken = await sarvam.tts(said, 'ta');
writeFileSync(`${out}/1-mother-ta.mp3`, spoken);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${out}/1-mother-ta.mp3`, '-ac', '1', '-ar', '16000', '-c:a', 'aac', '-b:a', '32k', `${out}/1-mother-ta.m4a`]);
const m4a = readFileSync(`${out}/1-mother-ta.m4a`);
console.log(`1. Tamil clip made: ${m4a.byteLength} bytes m4a (${ms(a)})`);

// 2. Speech to text, with the danger rules on what was heard.
a = t();
const heard = await sarvam.stt(new Uint8Array(m4a), 'audio/mp4', 'ta');
const safety = checkSafety(heard.text, 'ta');
console.log(`2. STT (${ms(a)}): "${heard.text}"`);
console.log(`   safety: ${safety ? JSON.stringify(safety) : 'none'}`);

// 2b. Auto-detect should also find Tamil.
a = t();
const auto = await sarvam.stt(new Uint8Array(m4a), 'audio/mp4', 'auto');
console.log(`   auto-detect heard language: ${auto.lang} (${ms(a)})`);

// 3. Translate for a Hindi-speaking ASHA.
a = t();
const hindi = await sarvam.translate(heard.text, 'ta', 'hi');
console.log(`3. ta→hi (${ms(a)}): "${hindi}"`);

// 4. Hindi audio through the Storage cache: first generated, then cached.
a = t();
const first = await tts({ text: hindi, lang: 'hi', model: config.SARVAM_TTS_MODEL, speaker: sarvam.speakerFor('hi'), pace: 1 });
const firstMs = ms(a);
a = t();
const again = await tts({ text: hindi, lang: 'hi', model: config.SARVAM_TTS_MODEL, speaker: sarvam.speakerFor('hi'), pace: 1 });
const res = await fetch(again.url);
const mp3 = new Uint8Array(await res.arrayBuffer());
writeFileSync(`${out}/4-asha-hi.mp3`, mp3);
const isMp3 = (mp3[0] === 0x49 && mp3[1] === 0x44 && mp3[2] === 0x33) || (mp3[0] === 0xff && (mp3[1]! & 0xe0) === 0xe0);
console.log(`4. Hindi audio: first cached=${first.cached} (${firstMs}), again cached=${again.cached} (${ms(a)}), download ${res.status}, ${mp3.byteLength} bytes, mp3=${isMp3}`);
const dur = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', `${out}/4-asha-hi.mp3`]).toString().trim();
console.log(`   duration ${Number(dur).toFixed(1)} s · storage path tts/${again.path}`);

const ok = heard.text.length > 0 && hindi.length > 0 && again.cached && res.ok && isMp3;
console.log(ok ? '\nROUND TRIP OK — audio in logs/roundtrip/' : '\nROUND TRIP FAILED');
process.exit(ok ? 0 : 1);
