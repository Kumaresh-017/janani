import { describe, expect, it } from 'vitest';
import { emptyPlan, hear, initialStateFrom } from '../birthplan/flow';

describe('talk flow', () => {
  it('skips what onboarding already saved', () => {
    const plan = emptyPlan();
    plan.transport = { status: 'confirmed', value: 'Auto' };
    const s = initialStateFrom({ name: 'Sunita', weeksPregnant: 28, plan });
    expect(s.step).toBe('feeling');
    const next = hear(s, 'I am fine', 'en');
    expect(next.state.step).toBe('companion');
  });

  it('stops on a danger sign and marks urgent', () => {
    const s = initialStateFrom(null);
    const r = hear(s, 'there is bleeding', 'en');
    expect(r.event).toBe('danger');
    expect(r.state.step).toBe('stopped');
    expect(r.state.flags.urgent).toBe(true);
  });

  it('does not treat a blood donor answer as a danger sign', () => {
    const s = { ...initialStateFrom({ name: 'Sunita', weeksPregnant: 28, plan: emptyPlan() }), step: 'bloodDonor' as const };
    const r = hear(s, 'my brother will give blood', 'en');
    expect(r.event).toBeUndefined();
    expect(r.state.phase).toBe('confirm');
  });

  it('confirms in Hindi', () => {
    const s = { ...initialStateFrom({ name: 'Sunita', weeksPregnant: 28, plan: emptyPlan() }), step: 'transport' as const };
    const asked = hear(s, 'ऑटो', 'hi');
    expect(asked.state.phase).toBe('confirm');
    const saved = hear(asked.state, 'हाँ', 'hi');
    expect(saved.state.plan.transport).toEqual({ status: 'confirmed', value: 'ऑटो' });
  });
});
