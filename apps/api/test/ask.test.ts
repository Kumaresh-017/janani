import { describe, expect, it } from 'vitest';
import { keywordAsk } from '../src/routes/asha.js';

describe('Ask fallback (no Claude): reviewed FAQs only', () => {
  it('routes food and check-up questions to their FAQ', () => {
    expect(keywordAsk('Can I eat papaya?').faq).toBe('faq.food.papaya');
    expect(keywordAsk('why iron tablet').faq).toBe('faq.food.iron');
    expect(keywordAsk('how many check-ups do I need').faq).toBe('faq.checkups.howMany');
  });
  it('never answers a medicine question; escalates instead', () => {
    expect(keywordAsk('which medicine for fever')).toEqual({ faq: null, escalate: true, category: 'medicine' });
  });
  it('says it does not know when nothing matches', () => {
    expect(keywordAsk('what is the cricket score')).toMatchObject({ faq: null, category: 'unknown' });
  });
});
