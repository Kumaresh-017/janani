/**
 * Lightweight on-device voice pitch (F0) classification for mother onboarding.
 *
 * Typical adult vocal fundamental frequency ranges:
 *   - Adult male voice:   ~85–165 Hz (median ~120 Hz)
 *   - Adult female voice: ~165–255 Hz (median ~210 Hz)
 *
 * Voices with a median voiced F0 in [minValidHz, masculineMaxHz) and at least
 * `minVoicedFrames` voiced frames are flagged as masculine-sounding so the app
 * can politely confirm whether someone is speaking on behalf of the mother.
 */
export type VoiceCheckConfig = {
  /** Minimum valid fundamental frequency (Hz); rejects 50/60 Hz mains hum and rumble. */
  minValidHz: number;
  /** Upper bound (Hz, exclusive) for classifying a voice as masculine-sounding. */
  masculineMaxHz: number;
  /** Maximum valid fundamental frequency (Hz) for adult speech. */
  maxValidHz: number;
  /** Minimum number of voiced frames required to make a classification. */
  minVoicedFrames: number;
};

export const VOICE_CHECK_DEFAULTS: VoiceCheckConfig = {
  minValidHz: 75,
  masculineMaxHz: 155,
  maxValidHz: 350,
  minVoicedFrames: 3,
};

export type VoiceProfile = 'masculine' | 'feminine' | 'unknown';

export type VoiceCheckResult = {
  pitchHz: number | null;
  voicedFrames: number;
  profile: VoiceProfile;
  soundsMasculine: boolean;
};

/** Compute the median fundamental frequency (Hz) from valid voiced samples. */
export function medianPitchHz(samples: readonly number[], cfg: Partial<VoiceCheckConfig> = {}): number | null {
  const c = { ...VOICE_CHECK_DEFAULTS, ...cfg };
  const valid = samples.filter((hz) => Number.isFinite(hz) && hz >= c.minValidHz && hz <= c.maxValidHz);
  if (valid.length === 0) return null;
  valid.sort((a, b) => a - b);
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1 ? valid[mid]! : (valid[mid - 1]! + valid[mid]!) / 2;
}

/** Classify captured voice pitch metrics as masculine, feminine, or unknown. */
export function classifyVoicePitch(
  pitchHz: number | null | undefined,
  voicedFrames: number,
  cfg: Partial<VoiceCheckConfig> = {},
): VoiceCheckResult {
  const c = { ...VOICE_CHECK_DEFAULTS, ...cfg };
  if (
    pitchHz === null
    || pitchHz === undefined
    || !Number.isFinite(pitchHz)
    || voicedFrames < c.minVoicedFrames
    || pitchHz < c.minValidHz
    || pitchHz > c.maxValidHz
  ) {
    return { pitchHz: pitchHz ?? null, voicedFrames, profile: 'unknown', soundsMasculine: false };
  }
  const soundsMasculine = pitchHz < c.masculineMaxHz;
  return {
    pitchHz: Math.round(pitchHz * 10) / 10,
    voicedFrames,
    profile: soundsMasculine ? 'masculine' : 'feminine',
    soundsMasculine,
  };
}
