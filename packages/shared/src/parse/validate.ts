import type { TranslationKey } from '../i18n';
import { parseName, parsePregnancy, parseWeeks, parseYesNo } from './answers';

/**
 * Indian mobile number: optional +91 / 91 / 0 prefix, then 10 digits starting 6–9.
 * Returns the 10 digits, or null when it is not a valid mobile number.
 */
export function normalizePhone(text: string): string | null {
  let d = text.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export function isValidPhone(text: string | undefined | null): boolean {
  return !!text && normalizePhone(text) !== null;
}

export type FieldKind = 'name' | 'phone' | 'pregnancy' | 'weeks' | 'yesno' | 'rch' | 'text';

/** Returns an i18n key describing what is wrong, or null when the answer is fine. */
export function validateField(kind: FieldKind, text: string): TranslationKey | null {
  const v = text.trim();
  if (!v) return null; // emptiness is handled by the required check
  switch (kind) {
    case 'name':
      return parseName(v) ? null : 'onb.err.name';
    case 'phone':
      return normalizePhone(v) ? null : 'onb.err.phone';
    case 'weeks':
      return parseWeeks(v) != null ? null : 'onb.err.weeks';
    case 'pregnancy':
      return parsePregnancy(v) ? null : 'onb.err.pregnancy';
    case 'yesno':
      return parseYesNo(v) === 'unclear' ? 'onb.err.yesno' : null;
    case 'rch':
      return /^[\p{L}\p{N}][\p{L}\p{N}\s/-]{4,}$/u.test(v) && /\d{4,}/.test(v.replace(/\D/g, '')) ? null : 'onb.err.rch';
    case 'text':
      return /\p{L}{2,}|\p{N}/u.test(v) ? null : 'onb.err.text';
  }
}

/** +91XXXXXXXXXX for an Indian mobile number, or null. */
export function toE164(text: string): string | null {
  const d = normalizePhone(text);
  return d ? `+91${d}` : null;
}

/** Phone number grouped the way Janani reads it back: "98765 43210". */
export function phoneForReadback(text: string): string | null {
  const d = normalizePhone(text);
  return d ? `${d.slice(0, 5)} ${d.slice(5)}` : null;
}
