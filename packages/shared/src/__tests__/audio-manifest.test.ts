import { describe, expect, it } from 'vitest';
import manifest from '../../../../content/audio-manifest.json';
import { LANGS, REVIEWED_LANGS, type LangCode } from '../langs';
import { LINES, STATIC_LINE_IDS, tileVoice } from '../content/lines';
import { textHash } from '../voice/audioHash';

type M = { clips: Record<string, Record<string, { hash: string; voice: string }>>; tiles: Record<string, { hash: string }> };
const m = manifest as M;
// The shared package has no Node types (it also runs in the app); Vitest runs it in Node.
declare const process: { env: Record<string, string | undefined> };

/**
 * Every static line has a bundled clip in all 5 languages, made from the CURRENT text.
 * Opt-in (`npm run audio:check`): recording is deferred until the content is final (M11),
 * and the app works without clips (live ElevenLabs speech, then the phone's voice).
 */
describe.skipIf(!process.env.AUDIO_CHECK)('audio manifest', () => {
  for (const lang of REVIEWED_LANGS) {
    it(`${lang}: every static line has an up-to-date clip`, () => {
      const missing = STATIC_LINE_IDS.filter((id) => m.clips[lang]?.[id]?.hash !== textHash(LINES[id]![lang]!));
      expect(missing, `run npm run audio:gen (${missing.length} missing or stale)`).toEqual([]);
    });
    it(`${lang}: all clips in one voice`, () => {
      expect(new Set(Object.values(m.clips[lang] ?? {}).map((c) => c.voice)).size).toBe(1);
    });
  }
  it('every language tile says its name', () => {
    for (const code of Object.keys(LANGS) as LangCode[]) expect(m.tiles[code]?.hash, code).toBe(textHash(tileVoice(code).text));
  });
});
