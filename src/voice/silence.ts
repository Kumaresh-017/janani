/** Pure silence detection for the recorder. Levels are RMS in 0..1 (1 = full scale). */

export function rms(samples: Int16Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] / 32768;
    sum += s * s;
  }
  return Math.sqrt(sum / samples.length);
}

export type SilenceDecision = 'continue' | 'silence' | 'max-length';

export type SilenceDetectorOptions = {
  /** RMS above this counts as speech. */
  threshold?: number;
  /** Stop after this long without speech. */
  silenceMs?: number;
  /** Hard cap on one recording. */
  maxMs?: number;
};

export type SilenceDetector = {
  /** Feed one buffer's level and duration; returns whether to keep recording. */
  push(level: number, durationMs: number): SilenceDecision;
  readonly heardSpeech: boolean;
};

export function createSilenceDetector({
  threshold = 0.02,
  silenceMs = 6000,
  maxMs = 60000,
}: SilenceDetectorOptions = {}): SilenceDetector {
  let elapsed = 0;
  let quietFor = 0;
  let heardSpeech = false;
  return {
    push(level, durationMs) {
      elapsed += durationMs;
      if (level >= threshold) {
        heardSpeech = true;
        quietFor = 0;
      } else {
        quietFor += durationMs;
      }
      if (elapsed >= maxMs) return 'max-length';
      if (quietFor >= silenceMs) return 'silence';
      return 'continue';
    },
    get heardSpeech() {
      return heardSpeech;
    },
  };
}
