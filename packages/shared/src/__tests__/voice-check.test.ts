import { describe, expect, it } from 'vitest';
import { classifyVoicePitch, medianPitchHz, VOICE_CHECK_DEFAULTS } from '../voice/voiceCheck';

describe('voiceCheck pitch classification', () => {
  it('computes median pitch while filtering out-of-range noise', () => {
    expect(medianPitchHz([])).toBeNull();
    expect(medianPitchHz([50, 60, 500])).toBeNull();
    expect(medianPitchHz([50, 110, 120, 130, 600])).toBe(120);
    expect(medianPitchHz([100, 120, 140, 160])).toBe(130);
  });

  it('flags typical masculine pitches with enough voiced frames', () => {
    for (const hz of [95, 118.4, 145, VOICE_CHECK_DEFAULTS.masculineMaxHz - 0.1]) {
      const res = classifyVoicePitch(hz, VOICE_CHECK_DEFAULTS.minVoicedFrames);
      expect(res.profile).toBe('masculine');
      expect(res.soundsMasculine).toBe(true);
    }
  });

  it('accepts typical feminine pitches without triggering voice check', () => {
    for (const hz of [VOICE_CHECK_DEFAULTS.masculineMaxHz, 175, 210, 245]) {
      const res = classifyVoicePitch(hz, 6);
      expect(res.profile).toBe('feminine');
      expect(res.soundsMasculine).toBe(false);
    }
  });

  it('returns unknown when audio is insufficient or out of vocal range', () => {
    expect(classifyVoicePitch(null, 0)).toEqual({
      pitchHz: null,
      voicedFrames: 0,
      profile: 'unknown',
      soundsMasculine: false,
    });
    expect(classifyVoicePitch(115, VOICE_CHECK_DEFAULTS.minVoicedFrames - 1).profile).toBe('unknown');
    expect(classifyVoicePitch(115, VOICE_CHECK_DEFAULTS.minVoicedFrames - 1).soundsMasculine).toBe(false);
    expect(classifyVoicePitch(60, 10).profile).toBe('unknown');
    expect(classifyVoicePitch(420, 10).profile).toBe('unknown');
  });
});
