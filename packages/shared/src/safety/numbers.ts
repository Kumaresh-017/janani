import type { StateCode } from '../langs';

/**
 * Emergency numbers. Replaces janani_old's ambulanceNumber(), which wrongly returned 102 for SOS.
 * - 108: emergency ambulance (SOS)
 * - 112: national emergency number, fallback when 108 fails
 * - 102: JSSK free planned transport (check-ups, delivery), NOT for emergencies
 * The database table `state_numbers` mirrors this and can override per state.
 */
export type StateNumbers = { ambulance: string; emergency: string; maternalTransport: string; helpline: string };

export const DEFAULT_NUMBERS: StateNumbers = { ambulance: '108', emergency: '112', maternalTransport: '102', helpline: '104' };

const OVERRIDES: Partial<Record<StateCode, Partial<StateNumbers>>> = {};

export function numbersFor(state: StateCode | null | undefined, demo?: { enabled: boolean; number?: string | null }): StateNumbers {
  const n = { ...DEFAULT_NUMBERS, ...(state ? OVERRIDES[state] : undefined) };
  // Demo safety: never dial real emergency services while rehearsing or on stage.
  if (demo?.enabled) {
    const d = demo.number?.trim();
    if (!d) throw new Error('DEMO_MODE is on but DEMO_EMERGENCY_NUMBER is empty: refusing to fall back to real emergency numbers');
    return { ambulance: d, emergency: d, maternalTransport: d, helpline: d };
  }
  return n;
}
