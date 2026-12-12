import { describe, expect, it } from 'vitest';
import { containsPhrase, normalise } from '../safety/match';
import { checkSafety, dangerCategory, isDangerSign } from '../safety/rules';
import { numbersFor } from '../safety/numbers';
import { DANGER_FALSE, DANGER_TRUE, runSafetySelfTest } from '../selftest';

describe('normalise (janani_old bug fix)', () => {
  it('keeps Indic vowel signs so different words stay different', () => {
    expect(normalise('खाना')).not.toBe(normalise('खून'));
    expect(normalise('दूर')).not.toBe(normalise('दौरा'));
    expect(normalise('खाना')).toBe('खाना');
  });
  it('strips punctuation, symbols and zero-width characters only', () => {
    expect(normalise('खून!! आ रहा है।')).toBe('खून आ रहा है');
    expect(normalise('Blood, please…')).toBe('blood please');
    expect(normalise('ক্‍ষ')).toBe('ক্ষ');
  });
  it('treats nukta and NFC variants as the same word', () => {
    expect(normalise('तेज़')).toBe(normalise('तेज'));
    expect(normalise('क़')).toBe(normalise('क़'));
  });
  it('matches whole words only', () => {
    expect(containsPhrase('रक्तदान शिविर', ['रक्त'])).toBe(false);
    expect(containsPhrase('रक्त आ रहा', ['रक्त'])).toBe(true);
  });
  it('matches a stem (phrase ending in *) only at the start of a word', () => {
    expect(containsPhrase('கால் வீங்கிருக்கு', ['வீங்கி*'])).toBe(true);
    expect(containsPhrase('தலை ரொம்ப வலிக்குது', ['தலை ரொம்ப வலி*'])).toBe(true);
    expect(containsPhrase('கால் வீங்கவில்லை', ['வீங்கி*', 'வீங்கு*'])).toBe(false); // "not swollen"
    expect(containsPhrase('வீக்கம் இல்லை', ['வீக்கம்*'])).toBe(false); // negated
    expect(containsPhrase('அவீங்கி', ['வீங்கி*'])).toBe(false);
  });
});

describe('danger rules: true alarms in 5 languages', () => {
  it.each(DANGER_TRUE)('flags "%s" (%s)', (text, lang) => {
    expect(isDangerSign(text, lang)).toBe(true);
  });
});

describe('danger rules: no false alarms', () => {
  it.each(DANGER_FALSE)('does not flag "%s" (%s)', (text, lang) => {
    expect(isDangerSign(text, lang)).toBe(false);
  });
  it('still flags when a negated mention is followed by a real one', () => {
    expect(isDangerSign('no bleeding yesterday but bleeding now', 'en')).toBe(true);
  });
});

describe('danger categories map to SOS pictures', () => {
  it.each([
    ['heavy bleeding', 'bleeding'],
    ['she had a fit', 'fits'],
    ['बच्चा हिल नहीं रहा', 'reduced_movement'],
    ['severe headache and blurred vision', 'pre_eclampsia'],
    ['she fainted', 'other'],
  ] as const)('%s → %s', (text, cat) => {
    expect(dangerCategory(text, text.match(/[a-z]/) ? 'en' : 'hi')).toBe(cat);
  });
});

describe('checkSafety', () => {
  it('orders matches by seriousness', () => {
    expect(checkSafety('I am bleeding and want medicine', 'en')).toEqual({ kind: 'danger', category: 'bleeding' });
    expect(checkSafety('labour pain started', 'en')).toEqual({ kind: 'sos', category: 'labour' });
    expect(checkSafety('my water broke', 'en')).toEqual({ kind: 'sos', category: 'labour' });
    expect(checkSafety('I want to die', 'en')).toEqual({ kind: 'selfHarm' });
    expect(checkSafety('which medicine should I take', 'en')).toEqual({ kind: 'medical' });
    expect(checkSafety('I feel very sad', 'en')).toEqual({ kind: 'lowMood' });
    expect(checkSafety('can I eat papaya', 'en')).toBeNull();
  });
  it('allows blood words only on the blood donor question', () => {
    expect(checkSafety('my brother will give blood', 'en', 'bloodDonor')).toBeNull();
    expect(checkSafety('my brother will give blood', 'en', 'transport')?.kind).toBe('danger');
    expect(checkSafety('I am bleeding', 'en', 'bloodDonor')?.kind).toBe('danger');
  });
  it('does not treat calling an ambulance as SOS on the transport question', () => {
    expect(checkSafety('call 108 ambulance', 'en', 'transport')).toBeNull();
  });
});

describe('emergency numbers', () => {
  it('uses 108 for SOS, 112 fallback and 102 for planned transport', () => {
    expect(numbersFor('TN')).toEqual({ ambulance: '108', emergency: '112', maternalTransport: '102', helpline: '104' });
  });
  it('demo mode replaces every emergency number', () => {
    expect(numbersFor('TN', { enabled: true, number: '+919000000000' }).ambulance).toBe('+919000000000');
  });
  it('demo mode without a demo number refuses rather than dialling real 108', () => {
    expect(() => numbersFor('TN', { enabled: true, number: '' })).toThrow();
  });
});

describe('device self-test', () => {
  it('passes every fixture under Node', () => {
    const r = runSafetySelfTest();
    expect(r.failed).toEqual([]);
    expect(r.features).toEqual({ unicodeProperty: true, lookbehind: true, normalize: true });
  });
});
