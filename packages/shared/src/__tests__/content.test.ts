import { describe, expect, it } from 'vitest';
import { REVIEWED_LANGS, LANGS, type LangCode } from '../langs';
import {
  LINES, LINE_FILES, LINE_GROUP, STATIC_LINE_IDS, clipName, isStaticLine, lineVars, monthTipId, registerGeneratedLines, resolveLine, tileVoice, weekLineId,
} from '../content/lines';
import { DANGER_CATEGORIES } from '../safety/rules';

const ids = Object.keys(LINES);

describe('content lines', () => {
  it('ids are unique across files', () => {
    const total = Object.values(LINE_FILES).reduce((n, f) => n + Object.keys(f).length, 0);
    expect(ids.length).toBe(total);
  });

  it('every line has all 5 reviewed languages with the same placeholders', () => {
    for (const id of ids) {
      const e = LINES[id]!;
      const want = lineVars(e.en ?? '').sort().join(',');
      for (const l of REVIEWED_LANGS) {
        expect(e[l], `${id} ${l}`).toBeTruthy();
        expect(lineVars(e[l]!).sort().join(','), `${id} ${l} placeholders`).toBe(want);
      }
    }
  });

  it('spoken lines stay short: questions under 12 English words, answers under 2,500 characters', () => {
    for (const id of ids) {
      const en = LINES[id]!.en!;
      if (en.trim().endsWith('?')) expect(en.split(/\s+/).length, id).toBeLessThanOrEqual(12);
      for (const l of REVIEWED_LANGS) expect(LINES[id]![l]!.length, `${id} ${l}`).toBeLessThan(2500);
    }
  });

  it('has a line for every week 4-40, every month tip and every SOS / first-aid category', () => {
    for (let w = 4; w <= 40; w++) expect(LINES[weekLineId(w)], `week ${w}`).toBeDefined();
    expect(weekLineId(2)).toBe('week.4');
    expect(weekLineId(43)).toBe('week.40');
    for (let m = 1; m <= 9; m++) expect(LINES[monthTipId(m)], `month ${m}`).toBeDefined();
    const cats = ['bleeding', 'labour', 'fits', 'reduced_movement', 'pre_eclampsia', 'other'];
    for (const c of cats) {
      expect(LINES[`sos.cat.${c}`], c).toBeDefined();
      expect(LINES[`aid.${c}.1`], `aid ${c}`).toBeDefined();
    }
    // every danger rule category has an SOS picture
    for (const c of DANGER_CATEGORIES) expect(LINES[`sos.cat.${c}`], c).toBeDefined();
  });

  it('safety and first-aid lines are flagged for health-worker review', () => {
    for (const id of ids) {
      if (id.startsWith('aid.') || id.startsWith('danger.sign') || id === 'danger.overlay') {
        expect(LINES[id]!.medical, id).toBe(true);
      }
    }
  });

  it('offline-critical SOS lines are static (bundled)', () => {
    for (const id of ['sos.start', 'sos.countdown', 'sos.offline', 'sos.say108.generic', 'sos.calling', 'sos.coming', 'danger.overlay', 'aid.bleeding.1']) {
      expect(isStaticLine(id), id).toBe(true);
    }
    expect(isStaticLine('sos.say108')).toBe(false);
  });

  it('clip file names are unique and valid Android resource names', () => {
    const names = new Set(STATIC_LINE_IDS.map(clipName));
    expect(names.size).toBe(STATIC_LINE_IDS.length);
    for (const n of names) expect(n).toMatch(/^[a-z][a-z0-9_]*$/);
  });

  it('every FAQ question has an answer', () => {
    const qs = ids.filter((id) => /^faq\..+\.q$/.test(id));
    expect(qs.length).toBeGreaterThanOrEqual(20);
    for (const q of qs) expect(LINES[q.replace(/\.q$/, '.a')], q).toBeDefined();
    expect(LINE_GROUP['faq.food.papaya.q']).toBe('faq');
  });
});

describe('resolveLine', () => {
  it('returns her reviewed language and fills placeholders', () => {
    expect(resolveLine('onb.name.readback', 'ta', { name: 'மீனா' })).toEqual({ text: 'உங்க பேரு மீனா. சரிதானா?', lang: 'ta', machine: false });
  });

  it('uses machine translations for the other languages, else the content fallback', () => {
    const other = (Object.keys(LANGS) as LangCode[]).find((c) => !(REVIEWED_LANGS as readonly string[]).includes(c))!;
    const before = resolveLine('common.yes', other)!;
    expect(before.machine).toBe(false);
    expect((REVIEWED_LANGS as readonly string[]).includes(before.lang)).toBe(true);
    registerGeneratedLines(other, { 'common.yes': 'X' });
    expect(resolveLine('common.yes', other)).toEqual({ text: 'X', lang: other, machine: true });
  });

  it('is null for an unknown id', () => {
    expect(resolveLine('nope', 'en')).toBeNull();
  });
});

describe('tileVoice', () => {
  it('speaks cloud-voice languages in their own voice and the rest with a Hindi voice', () => {
    expect(tileVoice('ta')).toEqual({ text: LANGS.ta.native, voiceLang: 'ta' });
    for (const code of Object.keys(LANGS) as LangCode[]) {
      const v = tileVoice(code);
      if (LANGS[code].voice !== 'cloud') {
        expect(v.voiceLang, code).toBe('hi');
        expect(v.text, code).not.toBe(LANGS[code].english);
      }
    }
  });
});
