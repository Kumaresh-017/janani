import {
  LANGS, resolveLine, textHash, tileVoice, voicePlan, type LangCode, type VoiceSource,
} from '@janani/shared';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';
import * as Speech from 'expo-speech';

import { api } from '@/lib/api';
import { logger } from '@/lib/log';
import { CLIPS, TILE_CLIPS } from './audioManifest.generated';

/**
 * Janani's voice. Every line plays from the best source available (docs/architecture.md §5):
 *   1. bundled clip (offline; only if its hash matches the current text)
 *   2. a clip already downloaded to this phone
 *   3. live Sarvam speech from the API (lines with her name, ASHA messages), saved for next time
 *   4. the phone's own text-to-speech
 *   5. nothing to hear: the text is on screen (it always is)
 * One line plays at a time; a new line or stop() cuts the current one.
 */
export type Said = { source: VoiceSource; text: string; lang: LangCode; machine: boolean };

let player: AudioPlayer | null = null;
let generation = 0;
let modeSet = false;
let deviceVoices: Promise<Set<string>> | null = null;
let stopCurrent: (() => void) | null = null;

const cacheDir = () => {
  const d = new Directory(Paths.cache, 'voice');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
};

async function ensurePlaybackMode(): Promise<void> {
  if (modeSet) return;
  // playsInSilentMode: a mother with the phone on silent still hears an SOS line
  await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'duckOthers' });
  modeSet = true;
}

/** Recording switches the session; the next playback must switch it back (else iOS uses the earpiece). */
export function playbackModeChanged(): void {
  modeSet = false;
}

function play(source: number | string, gen: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (gen !== generation) return resolve();
    const p = (player ??= createAudioPlayer(null, { updateInterval: 100 }));
    const sub = p.addListener('playbackStatusUpdate', (s) => {
      if (s.didJustFinish) done();
    });
    const failTimer = setTimeout(() => { if (!p.isLoaded) fail(new Error('clip did not load')); }, 5000);
    const done = () => { clearTimeout(failTimer); sub.remove(); stopCurrent = null; resolve(); };
    const fail = (e: Error) => { clearTimeout(failTimer); sub.remove(); stopCurrent = null; reject(e); };
    stopCurrent = () => { p.pause(); done(); };
    p.replace(typeof source === 'number' ? source : { uri: source });
    p.play();
  });
}

function speakDevice(text: string, lang: LangCode, gen: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (gen !== generation) return resolve();
    let settled = false;
    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      if (gen === generation) stopCurrent = null;
      if (err) reject(err);
      else resolve();
    };
    // Safety timeout in case Android TTS engine never fires onDone/onError.
    const guard = setTimeout(() => finish(), Math.max(8000, text.length * 140));
    stopCurrent = () => { void Speech.stop(); finish(); };
    Speech.speak(text, {
      language: LANGS[lang].deviceTts,
      rate: 1,
      onDone: () => finish(),
      onStopped: () => finish(),
      onError: (e) => finish(e),
    });
  });
}

/** api.tts can hang when the network is flaky/offline; cap the wait so we fall through to device TTS. */
const TTS_TIMEOUT_MS = 2500;
function ttsWithTimeout(text: string, lang: LangCode): Promise<{ url: string }> {
  return Promise.race([
    api.tts(text, lang),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('tts timeout')), TTS_TIMEOUT_MS)),
  ]);
}

async function hasDeviceVoice(_lang: LangCode): Promise<boolean> {
  // Always allow device TTS fallback: Android/iOS synthesizers often support Indian locales
  // even when getAvailableVoicesAsync() only reports the default system voice.
  return true;
}

/** Stop whatever is playing. */
export function stopSpeaking(): void {
  generation++;
  stopCurrent?.();
  stopCurrent = null;
}

/**
 * Speak text. `clipId` is the line id when the text is that line's static text (so its bundled
 * clip can be used); omit it for live text (her name, a translated ASHA message).
 */
type SpeakOpts = { clipId?: string; /** A language tile's own name (TILE_CLIPS). */ tile?: LangCode; machine?: boolean; /** Debug screen only: try just this source. */ only?: VoiceSource };

export function speakText(text: string, lang: LangCode, opts: SpeakOpts = {}): Promise<Said> {
  stopSpeaking();
  return speakIn(generation, text, lang, opts);
}

/** Speak as part of the run `gen`; gives up as soon as something else starts or stops speech. */
async function speakIn(gen: number, text: string, lang: LangCode, opts: SpeakOpts): Promise<Said> {
  await ensurePlaybackMode();
  const hash = textHash(text);
  const clip = opts.tile ? TILE_CLIPS[opts.tile] : opts.clipId ? CLIPS[lang]?.[opts.clipId] : undefined;
  const cached = new File(cacheDir(), `${lang}-${hash}-${text.length}.mp3`);
  const plan = opts.only ? [opts.only] : voicePlan({
    hasClip: clip?.hash === hash,
    cached: cached.exists,
    online: true, // M10 adds real connectivity; a failed live call falls through quickly
    sarvamVoice: LANGS[lang].voice === 'sarvam',
    deviceVoice: await hasDeviceVoice(lang),
  });
  for (const source of plan) {
    if (gen !== generation) break;
    const started = Date.now();
    try {
      if (source === 'bundled') await play(clip!.file, gen);
      else if (source === 'cache') await play(cached.uri, gen);
      else if (source === 'live') {
        const { url } = await ttsWithTimeout(text, lang);
        if (gen !== generation) break;
        await File.downloadFileAsync(url, cached, { idempotent: true }).catch(() => null);
        await play(cached.exists ? cached.uri : url, gen);
      } else if (source === 'device') await speakDevice(text, lang, gen);
      logger.debug('voice', `said via ${source}`, { lang, id: opts.clipId, ms: Date.now() - started });
      return { source, text, lang, machine: opts.machine ?? false };
    } catch (e) {
      logger.warn('voice', `${source} failed, trying next`, { lang, id: opts.clipId, error: String(e) });
    }
  }
  return { source: 'text', text, lang, machine: opts.machine ?? false };
}

function sayIn(gen: number, id: string, lang: LangCode, params?: Record<string, string | number>): Promise<Said | null> {
  const line = resolveLine(id, lang, params);
  if (!line) {
    logger.error('voice', 'unknown line', { id });
    return Promise.resolve(null);
  }
  const isStatic = !params || Object.keys(params).length === 0;
  return speakIn(gen, line.text, line.lang, { clipId: isStatic ? id : undefined, machine: line.machine });
}

/** Speak a line from content/lines in her language (with fallbacks), filling {placeholders}. */
export function say(id: string, lang: LangCode, params?: Record<string, string | number>): Promise<Said | null> {
  stopSpeaking();
  return sayIn(generation, id, lang, params);
}

/**
 * Speak lines one after another; onLine(i) fires as each starts (tile highlighting), and
 * onLine(-1) at the end. Any other speech or stopSpeaking() ends the run.
 */
export async function sayAll(ids: readonly string[], lang: LangCode, onLine?: (i: number) => void): Promise<void> {
  return sayLines(ids.map((id) => ({ id })), lang, onLine);
}

export type Line = { id: string; params?: Record<string, string | number> };

/** Like sayAll, for lines that may carry {placeholders}. Resolves when done or cut off. */
export async function sayLines(lines: readonly Line[], lang: LangCode, onLine?: (i: number) => void): Promise<void> {
  stopSpeaking();
  const gen = generation;
  for (let i = 0; i < lines.length; i++) {
    if (gen !== generation) return;
    onLine?.(i);
    await sayIn(gen, lines[i]!.id, lang, lines[i]!.params);
  }
  if (gen === generation) onLine?.(-1);
}

/** A language tile says its own name, in its own voice (or a Hindi voice when it has none). */
export function sayTile(code: LangCode): Promise<Said> {
  const v = tileVoice(code);
  return speakText(v.text, v.voiceLang, { tile: code });
}

export type SpokenOption = { id?: string; text?: string; params?: Record<string, string | number> };

/**
 * Speak intro lines, then read each option aloud one by one while calling onOption(i)
 * so the UI highlights the active tile (and onOption(-1) when finished).
 */
export async function sayOptions(
  intro: readonly Line[],
  options: readonly SpokenOption[],
  lang: LangCode,
  onOption?: (i: number) => void,
): Promise<void> {
  stopSpeaking();
  const gen = generation;
  for (let i = 0; i < intro.length; i++) {
    if (gen !== generation) return;
    await sayIn(gen, intro[i]!.id, lang, intro[i]!.params);
  }
  for (let i = 0; i < options.length; i++) {
    if (gen !== generation) return;
    onOption?.(i);
    const opt = options[i]!;
    if (opt.id) await sayIn(gen, opt.id, lang, opt.params);
    else if (opt.text) await speakIn(gen, opt.text, lang, {});
  }
  if (gen === generation) onOption?.(-1);
}

/**
 * The language screen: the question in the top language, then each tile's name while it is
 * highlighted (onTile(i), and -1 at the end).
 */
export async function sayTiles(introId: string, introLang: LangCode, codes: readonly LangCode[], onTile?: (i: number) => void): Promise<void> {
  stopSpeaking();
  const gen = generation;
  await sayIn(gen, introId, introLang);
  for (let i = 0; i < codes.length; i++) {
    if (gen !== generation) return;
    onTile?.(i);
    const v = tileVoice(codes[i]!);
    await speakIn(gen, v.text, v.voiceLang, { tile: codes[i] });
  }
  if (gen === generation) onTile?.(-1);
}
