/**
 * Script-aware font helpers. PURE: no React Native import — returns family-name
 * strings and plain style fragments only, so both the app and the API can use them.
 *
 * Family names must match the fonts loaded by the app (see fontFor / headingFont in theme).
 */
import { LANGS, type LangCode } from './langs';
import { fontFor, headingFont } from './theme';

export type ScriptFontOptions = { heading?: boolean };

/**
 * Bundled font family for a language's script.
 * - body text: the Noto/Mukta family that covers the script (fontFor).
 * - heading: the display family (headingFont, 'Baloo2') only for Latin/Devanagari,
 *   which it covers; every other script keeps its own script font so matras render.
 */
export function scriptFont(lang: LangCode, opts: ScriptFontOptions = {}): string {
  const script = LANGS[lang].script;
  const body = fontFor[script];
  if (opts.heading && (script === 'Latn' || script === 'Deva')) return headingFont;
  return body;
}

/**
 * Style fragment { fontFamily } for a language's script, ready to spread into a
 * text style. Kept framework-free (a plain object), so RN screens can spread it.
 */
export function scriptFontStyle(lang: LangCode, opts: ScriptFontOptions = {}): { fontFamily: string } {
  return { fontFamily: scriptFont(lang, opts) };
}
