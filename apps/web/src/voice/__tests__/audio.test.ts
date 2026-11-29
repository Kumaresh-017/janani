import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Language, type TranslationKey, t } from '../../i18n';
import { textHash } from '../audioHash';
import { AUDIO_MANIFEST } from '../audioManifest';

// Same fixed parameters as SPOKEN in scripts/generate-audio.py.
const PARAMS: Partial<Record<TranslationKey, Record<string, string>>> = { 'safety.dangerSigns': { number: '108' } };

// Phrases the screens speak with speak(); each needs a recording in every language.
const REQUIRED: TranslationKey[] = [
  'flow.ask.name', 'onb.ask.phone', 'onb.ask.pregnancy', 'flow.ask.transport', 'onb.ask.companionName',
  'onb.ask.companionRelation', 'onb.ask.companionPhone.generic', 'flow.ask.money', 'flow.ask.hospital',
  'flow.ask.bloodDonor', 'onb.why.bloodDonor', 'onb.ask.rchHave', 'onb.ask.rchNumber', 'onb.confirm.title',
  'onb.required', 'onb.err.name', 'onb.err.phone', 'onb.err.weeks', 'onb.err.yesno', 'onb.err.rch', 'onb.err.text',
  'safety.dangerSigns', 'flow.lowMood', 'flow.medical', 'meet.intro',
  'sos.title', 'sos.sub', 'sos.sent.title', 'sos.sent.sub',
];
const LANGS: Language[] = ['en', 'hi', 'mr', 'gu', 'ta'];

describe('recorded voice', () => {
  it('matches the FNV-1a hash used by the generator', () => {
    expect(textHash('')).toBe('811c9dc5');
    expect(textHash('a')).toBe('e40c292c');
  });

  it.each(LANGS)('%s: every recording matches the text on screen (rerun scripts/generate-audio.py if not)', (lang) => {
    const stale = Object.entries(AUDIO_MANIFEST[lang] ?? {})
      .filter(([key, hash]) => textHash(t(key as TranslationKey, PARAMS[key as TranslationKey], lang)) !== hash)
      .map(([key]) => key);
    expect(stale).toEqual([]);
  });

  it.each(LANGS)('%s: every spoken question and message has a recording on disk', (lang) => {
    const missing = REQUIRED.filter((key) => !AUDIO_MANIFEST[lang]?.[key] || !existsSync(resolve(__dirname, `../../../public/audio/${lang}/${key}.mp3`)));
    expect(missing).toEqual([]);
  });
});
