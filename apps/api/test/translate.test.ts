import { describe, expect, it } from 'vitest';
import { createTranslator, detectScriptLang, hasTargetScript, needsRetranslation } from '../src/services/translate.js';

describe('Google Translate service', () => {
  it('translates via keyless gtx endpoint and caches repeated lookups', async () => {
    let calls = 0;
    const tr = createTranslator({
      fetch: (async () => {
        calls += 1;
        return new Response(JSON.stringify([[['பிரியா', 'प्रिया', null, null, 10]], null, 'hi']), { status: 200 });
      }) as typeof fetch,
    });

    expect(await tr('प्रिया', 'hi', 'ta')).toBe('பிரியா');
    expect(await tr('प्रिया', 'hi', 'ta')).toBe('பிரியா');
    expect(calls).toBe(1);
  });

  it('uses Google Cloud Translation v2 when googleApiKey is provided', async () => {
    let url = '';
    const tr = createTranslator({
      googleApiKey: 'test-google-key',
      fetch: (async (u) => {
        url = String(u);
        return new Response(JSON.stringify({ data: { translations: [{ translatedText: 'नमस्ते' }] } }), { status: 200 });
      }) as typeof fetch,
    });

    expect(await tr('வணக்கம்', 'ta', 'hi')).toBe('नमस्ते');
    expect(url).toContain('translation.googleapis.com/language/translate/v2');
  });

  it('falls back to Claude when Google Translate fails', async () => {
    const tr = createTranslator({
      fetch: (async () => new Response('rate limit', { status: 429 })) as typeof fetch,
      claude: { translate: async (text, _f, to) => `[claude-${to}] ${text}` },
    });

    expect(await tr('வணக்கம்', 'ta', 'hi')).toBe('[claude-hi] வணக்கம்');
  });

  it('detects scripts and identifies poisoned same-text translations for re-translation', () => {
    expect(detectScriptLang('प्रिया', 'en')).toBe('hi');
    expect(detectScriptLang('பிரியா', 'en')).toBe('ta');
    expect(detectScriptLang('ಪ್ರಿಯಾ', 'en')).toBe('kn');
    expect(hasTargetScript('பிரியா', 'ta')).toBe(true);
    expect(hasTargetScript('प्रिया', 'ta')).toBe(false);

    // Poisoned: Tamil text saved under Hindi key
    expect(needsRetranslation('வணக்கம்', 'ta', 'hi', 'வணக்கம்')).toBe(true);
    // Valid: Hindi translation saved under Hindi key
    expect(needsRetranslation('வணக்கம்', 'ta', 'hi', 'नमस्ते')).toBe(false);
    // Missing translation
    expect(needsRetranslation('வணக்கம்', 'ta', 'hi', undefined)).toBe(true);
  });
});
