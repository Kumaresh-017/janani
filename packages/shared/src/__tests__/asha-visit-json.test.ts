import { describe, expect, it } from 'vitest';
import {
  ASHA_VISIT_FLOW, ASHA_VISIT_REQUIRED_FIELDS, extractAshaVisitFallback, getAshaVisitStep,
  gravidaOrdinalLabel, mergeVisitExtract, normalizeRchNumber, normalizeVisitPhone,
  rchTypeFromGravida, rchTypeLabel, resolveAshaVisitLine, unicodeDigitsToAscii, visitFieldLabel,
} from '../index';

const LANGS = ['en', 'ta', 'hi', 'mr', 'kn'] as const;

describe('asha-visit-flow.json loader', () => {
  it('loads all 4 steps in expected order', () => {
    expect(ASHA_VISIT_FLOW.steps.map((s) => s.id)).toEqual([
      'capture_visit_details',
      'missing_detail_followup',
      'readback_confirm',
      'verified_done',
    ]);
    expect(getAshaVisitStep('readback_confirm')?.order).toBe(3);
  });

  it('resolves every line, field label, rchType label, and gravida ordinal in all 5 languages', () => {
    for (const id of Object.keys(ASHA_VISIT_FLOW.lines)) {
      for (const lang of LANGS) {
        expect(resolveAshaVisitLine(id, lang)?.text, `${id} ${lang}`).toBeTruthy();
      }
    }
    for (const field of ASHA_VISIT_REQUIRED_FIELDS) {
      for (const lang of LANGS) {
        expect(visitFieldLabel(field, lang), `field ${field} ${lang}`).toBeTruthy();
      }
    }
    for (const rchType of ['new', 'existing'] as const) {
      for (const lang of LANGS) {
        expect(rchTypeLabel(rchType, lang), `rchType ${rchType} ${lang}`).toBeTruthy();
      }
    }
    for (const g of [1, 2, 3, 4, 5]) {
      for (const lang of LANGS) {
        expect(gravidaOrdinalLabel(g, lang), `gravida ${g} ${lang}`).toBeTruthy();
      }
    }
  });

  it('interpolates parameters in readback and prompt lines', () => {
    const intro = resolveAshaVisitLine('visit.prompt.intro', 'en', { mother_name: 'Lakshmi' });
    expect(intro?.text).toContain('Lakshmi');
    const rb = resolveAshaVisitLine('visit.readback.confirm', 'ta', {
      rch_id: '123456789012',
      rch_type_label: rchTypeLabel('new', 'ta'),
      contact_phone: '9876543210',
      hospital: 'மதுரை GH',
      pregnancy_order: gravidaOrdinalLabel(1, 'ta'),
    });
    expect(rb?.text).toContain('123456789012');
    expect(rb?.text).toContain('9876543210');
    expect(rb?.text).toContain('மதுரை GH');
  });
});

describe('ASHA visit normalization & merging', () => {
  it('converts Indic numerals and spoken digits to strict ASCII digits for RCH ID', () => {
    expect(unicodeDigitsToAscii('१२३४५६७८९०')).toBe('1234567890');
    expect(normalizeRchNumber('RCH-१२३४ 5678 9012')).toBe('123456789012');
    expect(normalizeRchNumber('೧೨೩೪೫೬೭೮')).toBe('12345678');
    expect(normalizeRchNumber('one two three four five six')).toBe('123456');
    expect(normalizeRchNumber('12')).toBeNull();
  });

  it('normalizes Indian phone numbers to 10 digits and +91 E.164', () => {
    expect(normalizeVisitPhone('+91 98765-43210')).toEqual({ tenDigits: '9876543210', e164: '+919876543210' });
    expect(normalizeVisitPhone('09876543210')).toEqual({ tenDigits: '9876543210', e164: '+919876543210' });
    expect(normalizeVisitPhone('९८७६५४३२१०')).toEqual({ tenDigits: '9876543210', e164: '+919876543210' });
    expect(normalizeVisitPhone('12345')).toBeNull();
  });

  it('derives rchType from gravida and merges partial follow-up & correction patches', () => {
    expect(rchTypeFromGravida(1)).toBe('new');
    expect(rchTypeFromGravida(2)).toBe('existing');
    expect(rchTypeFromGravida(4)).toBe('existing');

    const step1 = mergeVisitExtract(null, {
      rchNumber: 'RCH 1234 5678 9012',
      emergencyContactName: 'Murugan',
      emergencyContactPhone: '+91 98765 43210',
      gravida: 1,
    });
    expect(step1.extracted).toEqual({
      rchNumber: '123456789012',
      emergencyContactName: 'Murugan',
      emergencyContactPhone: '9876543210',
      nearbyHospital: null,
      gravida: 1,
      rchType: 'new',
    });
    expect(step1.missingFields).toEqual(['nearbyHospital']);

    const step2 = mergeVisitExtract(step1.extracted, { nearbyHospital: 'Melur GH' });
    expect(step2.missingFields).toEqual([]);
    expect(step2.filledFields).toEqual(['nearbyHospital']);

    const patch = mergeVisitExtract(step2.extracted, { gravida: 2, nearbyHospital: 'Madurai GH' });
    expect(patch.extracted.rchType).toBe('existing');
    expect(patch.extracted.nearbyHospital).toBe('Madurai GH');
    expect(patch.extracted.rchNumber).toBe('123456789012');
  });

  it('deterministic fallback extracts RCH digits, phone, hospital, and gravida cue', () => {
    const fb = extractAshaVisitFallback('RCH 123456789012 contact phone 9876543210 nearby hospital Melur GH, first pregnancy');
    expect(fb.rchNumber).toBe('123456789012');
    expect(fb.emergencyContactPhone).toBe('9876543210');
    expect(fb.nearbyHospital).toBe('Melur GH');
    expect(fb.gravida).toBe(1);
  });
});
