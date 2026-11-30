import { describe, expect, it } from 'vitest';
import { checkSafety, isDangerSign } from '../rules';

describe('safety rules', () => {
  it.each([
    ['I am bleeding a lot', 'en'],
    ['खून आ रहा है', 'hi'],
    ['baby not moving since morning', 'en'],
    ['बच्चा हिल नहीं रहा', 'hi'],
    ['இரத்தம் வருகிறது', 'ta'],
  ] as const)('flags "%s" as a danger sign', (text, lang) => {
    expect(isDangerSign(text, lang)).toBe(true);
  });

  it('checks English phrases in every language', () => {
    expect(isDangerSign('bleeding', 'gu')).toBe(true);
  });

  it('does not flag everyday answers', () => {
    expect(checkSafety('husband will take me on his bike', 'en', 'transport')).toBeNull();
    expect(checkSafety('I am fit and fine', 'en', 'name')).toBeNull();
  });

  it('allows blood words only on the blood donor question', () => {
    expect(checkSafety('my brother will give blood', 'en', 'bloodDonor')).toBeNull();
    expect(checkSafety('my brother will give blood', 'en', 'transport')).toBe('danger');
    expect(checkSafety('I am bleeding', 'en', 'bloodDonor')).toBe('danger');
  });

  it('orders matches by seriousness', () => {
    expect(checkSafety('labour pain started', 'en')).toBe('sos');
    expect(checkSafety('which medicine should I take', 'en')).toBe('medical');
    expect(checkSafety('I want to die', 'en')).toBe('selfHarm');
  });
});
