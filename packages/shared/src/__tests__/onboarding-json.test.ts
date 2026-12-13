import { describe, expect, it } from 'vitest';
import {
  approxMonthFromLmpMonth, isNoOwnPhone, matchLanguage, ONBOARDING_FLOW, parseConsentReply,
  parseMonths, parseYesNo, phoneInPairs, resolveOnboardingLine, spokenToDigits,
} from '../index';

describe('onboarding-flow.json', () => {
  it('loads all 8 steps in the expected order', () => {
    expect(ONBOARDING_FLOW.steps.map((s) => s.id)).toEqual([
      'language', 'intro_consent', 'name', 'phone', 'months', 'lmp_month', 'login_success', 'asha_intro',
    ]);
  });

  it('resolves every prompt lineId in all 5 languages', () => {
    for (const step of ONBOARDING_FLOW.steps) {
      for (const id of step.prompt.lineIds) {
        if (id.startsWith('onb.lang.')) continue;
        for (const lang of ['en', 'ta', 'kn', 'mr', 'hi'] as const) {
          expect(resolveOnboardingLine(id, lang)?.text, `${step.id} ${id} ${lang}`).toBeTruthy();
        }
      }
    }
  });

  it('configures voiceCheck on the language step with all 5 language scripts', () => {
    const langStep = ONBOARDING_FLOW.steps.find((s) => s.id === 'language');
    expect(langStep?.voiceCheck).toEqual({
      enabled: true,
      askLineId: 'onb.voiceCheck.ask',
      rejectLineId: 'onb.voiceCheck.mothersOnly',
      onYes: 'proceed',
      onNo: 'go_back',
    });
    for (const id of ['onb.voiceCheck.ask', 'onb.voiceCheck.mothersOnly'] as const) {
      for (const lang of ['en', 'ta', 'kn', 'mr', 'hi'] as const) {
        expect(resolveOnboardingLine(id, lang)?.text, `${id} ${lang}`).toBeTruthy();
      }
    }
  });
});

describe('5-language onboarding parsers', () => {
  it('matches spoken languages', () => {
    expect(matchLanguage('தமிழ்')).toBe('ta');
    expect(matchLanguage('Kannada')).toBe('kn');
    expect(matchLanguage('हिंदी')).toBe('hi');
    expect(matchLanguage('मराठी')).toBe('mr');
    expect(matchLanguage('English')).toBe('en');
  });

  it('parses consent replies', () => {
    expect(parseConsentReply('Yes')).toBe('yes');
    expect(parseConsentReply('சரி')).toBe('yes');
    expect(parseConsentReply('Not now')).toBe('later');
    expect(parseConsentReply('ಇದು ಯಾಕೆ?')).toBe('why');
  });

  it('detects no own phone and converts spoken digits', () => {
    expect(isNoOwnPhone("I don't have a phone")).toBe(true);
    expect(spokenToDigits('nine eight seven six five four three two one zero')).toBe('9876543210');
    expect(phoneInPairs('9876543210')).toBe('9 8, 7 6, 5 4, 3 2, 1 0');
  });

  it('estimates pregnancy month from LMP month', () => {
    expect(approxMonthFromLmpMonth(7, '2026-12-12')).toBeGreaterThanOrEqual(5);
    expect(approxMonthFromLmpMonth(7, '2026-12-12')).toBeLessThanOrEqual(7);
  });

  it('parses colloquial spoken months and yes/no across all 5 languages', () => {
    expect(parseMonths('moonu')).toBe(3);
    expect(parseMonths('மூணு')).toBe(3);
    expect(parseMonths('ரெண்டு')).toBe(2);
    expect(parseMonths('3வது')).toBe(3);
    expect(parseMonths('mooru')).toBe(3);
    expect(parseMonths('paanch')).toBe(5);
    expect(parseMonths('don')).toBe(2);
    expect(parseYesNo('seri')).toBe('yes');
    expect(parseYesNo('aama')).toBe('yes');
    expect(parseYesNo('ஆமா')).toBe('yes');
    expect(parseYesNo('haudu')).toBe('yes');
    expect(parseYesNo('theek hai')).toBe('yes');
    expect(parseYesNo('barobar')).toBe('yes');
    expect(parseYesNo('illa')).toBe('no');
  });
});
