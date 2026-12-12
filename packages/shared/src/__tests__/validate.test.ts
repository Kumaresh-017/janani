import { describe, expect, it } from 'vitest';
import { normalizePhone, validateField } from '../parse/validate';

describe('normalizePhone', () => {
  it.each([
    ['9876543210', '9876543210'],
    ['+91 98765 43210', '9876543210'],
    ['098765-43210', '9876543210'],
    ['919876543210', '9876543210'],
  ])('%s', (text, expected) => {
    expect(normalizePhone(text)).toBe(expected);
  });

  it.each(['12', '12345678', '1234567890', '98765432101'])('rejects %s', (text) => {
    expect(normalizePhone(text)).toBeNull();
  });
});

describe('validateField', () => {
  it('accepts good answers', () => {
    expect(validateField('name', 'Sunita Devi')).toBeNull();
    expect(validateField('phone', '98765 43210')).toBeNull();
    expect(validateField('pregnancy', '7th month')).toBeNull();
    expect(validateField('weeks', '28')).toBeNull();
    expect(validateField('yesno', 'हाँ')).toBeNull();
    expect(validateField('rch', '123456789012')).toBeNull();
    expect(validateField('text', 'auto')).toBeNull();
  });

  it('names the problem', () => {
    expect(validateField('name', '1')).toBe('onb.err.name');
    expect(validateField('phone', '12')).toBe('onb.err.phone');
    expect(validateField('pregnancy', 'soon')).toBe('onb.err.pregnancy');
    expect(validateField('weeks', '7 months')).toBe('onb.err.weeks');
    expect(validateField('yesno', 'maybe')).toBe('onb.err.yesno');
    expect(validateField('rch', 'abc')).toBe('onb.err.rch');
    expect(validateField('text', '.')).toBe('onb.err.text');
  });
});
