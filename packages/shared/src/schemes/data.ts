import central from '../../../../content/schemes/central.json';
import gj from '../../../../content/schemes/GJ.json';
import ka from '../../../../content/schemes/KA.json';
import mh from '../../../../content/schemes/MH.json';
import mp from '../../../../content/schemes/MP.json';
import tn from '../../../../content/schemes/TN.json';
import up from '../../../../content/schemes/UP.json';
import { contentLang, type LangCode } from '../langs';
import type { Scheme } from './engine';

/**
 * The scheme list, bundled in the app and the API (content/schemes/*.json, checked against
 * official sources). The engine decides eligibility on the phone, so "Money you can get"
 * works offline.
 */
export const SCHEMES: readonly Scheme[] = [...central, ...tn, ...ka, ...mp, ...gj, ...mh, ...up] as Scheme[];

export const SCHEME_BY_ID: Readonly<Record<string, Scheme>> = Object.fromEntries(SCHEMES.map((s) => [s.id, s]));

/** A scheme's text in her language (name, what to say, next step); reviewed-language fallback, then English. */
export function schemeText(s: Scheme, field: 'name' | 'say' | 'next', lang: LangCode): string {
  const m = s[field];
  if (!m) return '';
  return m[contentLang(lang)] ?? m.en ?? '';
}

/** ₹ amount with Indian digit grouping: 18000 → "18,000", 500000 → "5,00,000". */
export function rupees(n: number): string {
  const s = String(Math.round(n));
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  return `${s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`;
}
