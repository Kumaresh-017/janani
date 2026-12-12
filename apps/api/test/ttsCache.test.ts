import { describe, expect, it } from 'vitest';
import { makeTtsCache, ttsPath, type BlobStore, type TtsKeyInput } from '../src/services/ttsCache.js';

function memoryStore() {
  const files = new Map<string, Uint8Array>();
  const store: BlobStore = {
    exists: async (p) => files.has(p),
    put: async (p, b) => void files.set(p, b),
    signedUrl: async (p, s) => `https://storage.test/${p}?ttl=${s}`,
  };
  return { files, store };
}

const key = (text: string, extra: Partial<TtsKeyInput> = {}): TtsKeyInput =>
  ({ text, lang: 'ta', model: 'bulbul:v3', speaker: 'kavya', pace: 0.95, ...extra });

describe('ttsPath', () => {
  it('is stable for the same line and changes with voice settings', () => {
    expect(ttsPath(key('வணக்கம்'))).toBe(ttsPath(key('  வணக்கம் ')));
    expect(ttsPath(key('é'))).toBe(ttsPath(key('é'))); // NFC
    expect(ttsPath(key('a'))).not.toBe(ttsPath(key('a', { speaker: 'other' })));
    expect(ttsPath(key('a'))).not.toBe(ttsPath(key('a', { pace: 1 })));
    expect(ttsPath(key('a'))).toMatch(/^ta\/[0-9a-f]{2}\/[0-9a-f]{64}\.mp3$/);
  });
});

describe('tts cache', () => {
  it('generates once, then serves from storage', async () => {
    const { files, store } = memoryStore();
    let generated = 0;
    const tts = makeTtsCache(store, async () => { generated++; return new Uint8Array([1, 2, 3]); });
    const a = await tts(key('hello'));
    const b = await tts(key('hello'));
    expect(a.cached).toBe(false);
    expect(b.cached).toBe(true);
    expect(generated).toBe(1);
    expect(files.size).toBe(1);
    expect(a.url).toContain(a.path);
  });
  it('shares one generation between concurrent requests', async () => {
    const { store } = memoryStore();
    let generated = 0;
    const tts = makeTtsCache(store, async () => { generated++; await new Promise((r) => setTimeout(r, 10)); return new Uint8Array([1]); });
    await Promise.all([tts(key('same')), tts(key('same')), tts(key('same'))]);
    expect(generated).toBe(1);
  });
  it('finds lines another server instance already stored', async () => {
    const { files, store } = memoryStore();
    files.set(ttsPath(key('old')), new Uint8Array([9]));
    const tts = makeTtsCache(store, async () => { throw new Error('should not generate'); });
    expect((await tts(key('old'))).cached).toBe(true);
  });
});
