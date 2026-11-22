import { createSilenceDetector, rms } from '../silence';

describe('rms', () => {
  it('is 0 for silence and empty input', () => {
    expect(rms(new Int16Array(100))).toBe(0);
    expect(rms(new Int16Array(0))).toBe(0);
  });

  it('is about 1 for a full-scale square wave', () => {
    const square = Int16Array.from({ length: 100 }, (_, i) => (i % 2 ? 32767 : -32768));
    expect(rms(square)).toBeCloseTo(1, 3);
  });
});

describe('createSilenceDetector', () => {
  const QUIET = 0.001;
  const LOUD = 0.2;

  it('stops after 6 s without speech', () => {
    const detector = createSilenceDetector();
    for (let i = 0; i < 59; i++) expect(detector.push(QUIET, 100)).toBe('continue');
    expect(detector.push(QUIET, 100)).toBe('silence');
    expect(detector.heardSpeech).toBe(false);
  });

  it('resets the silence clock when speech is heard', () => {
    const detector = createSilenceDetector();
    for (let i = 0; i < 50; i++) detector.push(QUIET, 100);
    expect(detector.push(LOUD, 100)).toBe('continue');
    expect(detector.heardSpeech).toBe(true);
    for (let i = 0; i < 59; i++) expect(detector.push(QUIET, 100)).toBe('continue');
    expect(detector.push(QUIET, 100)).toBe('silence');
  });

  it('stops at the maximum length even while speaking', () => {
    const detector = createSilenceDetector({ maxMs: 1000 });
    for (let i = 0; i < 9; i++) expect(detector.push(LOUD, 100)).toBe('continue');
    expect(detector.push(LOUD, 100)).toBe('max-length');
  });
});
