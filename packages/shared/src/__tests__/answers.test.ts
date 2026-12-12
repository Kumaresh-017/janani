import { describe, expect, it } from 'vitest';
import { extractOnboardingDetails, monthFromWeeks, parseName, parsePregnancy, parseWeeks, parseYesNo, weeksPregnant } from '../parse/answers';

describe('parseYesNo', () => {
  it.each([
    ['yes', 'yes'], ['Haan ji', 'yes'], ['हाँ', 'yes'], ['हाँ जी', 'yes'], ['होय', 'yes'],
    ['હા', 'yes'], ['ஆம்', 'yes'], ['ஆமாம் சரி', 'yes'],
    ['no', 'no'], ['नहीं', 'no'], ['नाही', 'no'], ['ના', 'no'], ['இல்லை', 'no'],
  ])('%s → %s', (text, expected) => {
    expect(parseYesNo(text)).toBe(expected);
  });

  it('does not read yes inside other words', () => {
    expect(parseYesNo('right now is fine')).toBe('unclear');
    expect(parseYesNo('hospital')).toBe('unclear');
  });
});

describe('parsePregnancy', () => {
  it.each([
    ['7 months', { unit: 'month', value: 7 }],
    ['7th month', { unit: 'month', value: 7 }],
    ['seventh month', { unit: 'month', value: 7 }],
    ['सातवाँ महीना', { unit: 'month', value: 7 }],
    ['7 महीने', { unit: 'month', value: 7 }],
    ['सातवा महिना', { unit: 'month', value: 7 }],
    ['સાતમો મહિનો', { unit: 'month', value: 7 }],
    ['ஏழாம் மாதம்', { unit: 'month', value: 7 }],
    ['28 weeks', { unit: 'week', value: 28 }],
    ['28 सप्ताह', { unit: 'week', value: 28 }],
    ['28 வாரங்கள்', { unit: 'week', value: 28 }],
    ['7', { unit: 'month', value: 7 }],
    ['30', { unit: 'week', value: 30 }],
  ])('%s', (text, expected) => {
    expect(parsePregnancy(text)).toEqual(expected);
  });

  it.each(['12 months', '60 weeks', '2 weeks', 'not sure', '99'])('rejects %s', (text) => {
    expect(parsePregnancy(text)).toBeNull();
  });

  it('converts months to weeks and back', () => {
    expect(weeksPregnant({ unit: 'month', value: 7 })).toBe(28);
    expect(monthFromWeeks(28)).toBe(7);
    expect(monthFromWeeks(40)).toBe(10);
  });
});

describe('parseName', () => {
  it('keeps names in any script', () => {
    expect(parseName('my name is sunita devi')).toBe('Sunita Devi');
    expect(parseName('मेरा नाम सुनीता है')).toBe('सुनीता');
    expect(parseName('சுனிதா')).toBe('சுனிதா');
  });
  it.each(['1', '12345', 'a', 'Sunita2'])('rejects %s', (text) => {
    expect(parseName(text)).toBeNull();
  });
});

describe('parseWeeks (onboarding records weeks only)', () => {
  it.each([
    ['28', 28], ['28 weeks', 28], ['week 28', 28], ['28th week', 28], ['28 सप्ताह', 28],
    ['28 हफ्ते', 28], ['28 आठवडे', 28], ['28 અઠવાડિયા', 28], ['28 வாரங்கள்', 28], ['4', 4], ['42', 42],
  ])('%s → %i', (text, weeks) => {
    expect(parseWeeks(text)).toBe(weeks);
  });

  it.each(['7 months', '7 महीने', 'seventh month', '3', '43', '99', 'soon', ''])('rejects %s', (text) => {
    expect(parseWeeks(text)).toBeNull();
  });
});

describe('extractOnboardingDetails', () => {
  it.each([
    ['My name is Janani, I am 5 months pregnant', { name: 'Janani', months: 5, phone: null }],
    ['Pretty and three months pregnant', { name: 'Pretty', months: 3, phone: null }],
    ['I am Lakshmi, four months pregnant', { name: 'Lakshmi', months: 4, phone: null }],
    ['Saraswathi, 4 months, 9876543210', { name: 'Saraswathi', months: 4, phone: '9876543210' }],
    ['Hi my name is Sunita Devi and I am 7 months', { name: 'Sunita Devi', months: 7, phone: null }],
    ['मेरा नाम सुनीता है और मैं 5 महीने की गर्भवती हूँ', { name: 'सुनीता', months: 5, phone: null }],
    ['என் பெயர் லட்சுமி, 5 மாதம் கர்ப்பம்', { name: 'லட்சுமி', months: 5, phone: null }],
    ['I am 6 months pregnant', { name: null, months: 6, phone: null }],
  ])('%s', (text, expected) => {
    expect(extractOnboardingDetails(text)).toEqual(expected);
  });
});
