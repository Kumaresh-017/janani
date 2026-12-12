import { describe, expect, it } from 'vitest';
import { makeEndpointer } from '../voice/endpoint';
import { voicePlan } from '../voice/source';

const feed = (levels: number[], stepMs = 100) => {
  const e = makeEndpointer();
  for (let i = 0; i < levels.length; i++) {
    const s = e.update(i * stepMs, levels[i]);
    if (s !== 'listening') return { state: s, at: i * stepMs };
  }
  return { state: 'listening' as const, at: -1 };
};

describe('endpointing', () => {
  it('stops 2 s after speech ends', () => {
    const r = feed([...Array(10).fill(-60), ...Array(20).fill(-20), ...Array(30).fill(-60)]);
    expect(r).toEqual({ state: 'silence', at: 5000 });
  });
  it('a short pause mid-sentence does not stop it', () => {
    expect(feed([...Array(10).fill(-20), ...Array(8).fill(-60), ...Array(10).fill(-20)]).state).toBe('listening');
  });
  it('gives up after 10 s of nothing', () => {
    expect(feed(Array(110).fill(-60))).toEqual({ state: 'nothing', at: 10000 });
  });
  it('caps at 30 s', () => {
    expect(feed(Array(400).fill(-20))).toEqual({ state: 'max', at: 30000 });
  });
  it('without levels only the cap applies', () => {
    const e = makeEndpointer();
    expect(e.update(9000)).toBe('listening');
    expect(e.update(30000)).toBe('max');
  });
});

describe('voicePlan', () => {
  it('prefers the bundled clip and always ends with text', () => {
    expect(voicePlan({ hasClip: true, cached: false, online: true, sarvamVoice: true, deviceVoice: true }))
      .toEqual(['bundled', 'live', 'device', 'text']);
  });
  it('offline without a clip: cache, then the phone voice', () => {
    expect(voicePlan({ hasClip: false, cached: true, online: false, sarvamVoice: true, deviceVoice: true }))
      .toEqual(['cache', 'device', 'text']);
  });
  it('a language Sarvam cannot speak never goes live', () => {
    expect(voicePlan({ hasClip: false, cached: false, online: true, sarvamVoice: false, deviceVoice: false })).toEqual(['text']);
  });
});
