/**
 * Live voice round trip against real ElevenLabs + Google Translate + Supabase Storage:
 *   Tamil text → ElevenLabs voice → m4a "recording" → /stt logic → translate ta→hi → cached Hindi audio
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
import { makeClaude } from '../src/services/claude.js';
import { ElevenLabsClient, parseSpeakerMap } from '../src/services/elevenlabs.js';
import { createTranslator } from '../src/services/translate.js';
import { makeTtsCache, supabaseBlobStore } from '../src/services/ttsCache.js';

const { config } = loadConfig();
const db = adminClient(config);
if (!db || !config.ELEVENLABS_API_KEY) throw new Error('needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and ELEVENLABS_API_KEY in .env');

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../../logs/roundtrip');
mkdirSync(out, { recursive: true });

const claude = makeClaude(config.ANTHROPIC_API_KEY, config.ANTHROPIC_MODEL);
const googleTranslator = createTranslator({
  googleApiKey: config.GOOGLE_TRANSLATE_API_KEY || undefined,
  claude,
});
const voice = new ElevenLabsClient({
  apiKey: config.ELEVENLABS_API_KEY,
  sttModel: config.ELEVENLABS_STT_MODEL,
  ttsModel: config.ELEVENLABS_TTS_MODEL,
  voiceId: config.ELEVENLABS_VOICE_ID,
  voiceByLang: parseSpeakerMap(config.ELEVENLABS_VOICE_BY_LANG),
  translateFn: (t, f, to) => googleTranslator(t, f, to),
});
const tts = makeTtsCache(supabaseBlobStore(db, 'tts'), (k) => voice.tts(k.text, k.lang, { pace: k.pace }));
const t = () => performance.now();
const ms = (a: number) => `${Math.round(performance.now() - a)} ms`;

console.log(`models: stt ${config.ELEVENLABS_STT_MODEL} · tts ${config.ELEVENLABS_TTS_MODEL} (${config.ELEVENLABS_VOICE_ID})`);

// 1. The "mother" speaks Tamil: make a real m4a, as the phone's recorder would.
const said = 'காலைல இருந்து ரொம்ப தலை வலிக்குது, கால் வீங்கிருக்கு';
let a = t();
const spoken = await voice.tts(said, 'ta');
writeFileSync(`${out}/1-mother-ta.mp3`, spoken);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${out}/1-mother-ta.mp3`, '-ac', '1', '-ar', '16000', '-c:a', 'aac', '-b:a', '32k', `${out}/1-mother-ta.m4a`]);
const m4a = readFileSync(`${out}/1-mother-ta.m4a`);
console.log(`1. Tamil clip made: ${m4a.byteLength} bytes m4a (${ms(a)})`);

// 2. Speech to text, with the danger rules on what was heard.
a = t();
const heard = await voice.stt(new Uint8Array(m4a), 'audio/mp4', 'ta');
const safety = checkSafety(heard.text, 'ta');
console.log(`2. STT (${ms(a)}): "${heard.text}"`);
console.log(`   safety: ${safety ? JSON.stringify(safety) : 'none'}`);

// 2b. Auto-detect should also find Tamil.
a = t();
const auto = await voice.stt(new Uint8Array(m4a), 'audio/mp4', 'auto');
console.log(`   auto-detect heard language: ${auto.lang} (${ms(a)})`);

// 3. Translate for a Hindi-speaking ASHA.
a = t();
const hindi = await voice.translate(heard.text, 'ta', 'hi');
console.log(`3. ta→hi (${ms(a)}): "${hindi}"`);

// 4. Hindi audio through the Storage cache: first generated, then cached.
a = t();
const first = await tts({ text: hindi, lang: 'hi', model: config.ELEVENLABS_TTS_MODEL, speaker: voice.speakerFor('hi'), pace: 1 });
const firstMs = ms(a);
a = t();
const again = await tts({ text: hindi, lang: 'hi', model: config.ELEVENLABS_TTS_MODEL, speaker: voice.speakerFor('hi'), pace: 1 });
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
