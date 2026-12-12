/**
 * When to stop listening (the mic screen has no stop button to find).
 * Fed the recorder's level (dB, from expo-audio metering) every ~100 ms:
 * - stop 2 s after she stops talking (only once speech was heard)
 * - stop at 30 s whatever happens
 * - give up after 10 s if she never said anything (the screen then re-asks once)
 * If the platform gives no level, only the 15 s cap applies.
 */
export type EndpointConfig = {
  /** At or above this level counts as speech. */
  speechDb: number;
  /** Below this level counts as silence. */
  silenceDb: number;
  silenceMs: number;
  maxMs: number;
  noSpeechMs: number;
};

export const ENDPOINT_DEFAULTS: EndpointConfig = { speechDb: -35, silenceDb: -45, silenceMs: 2_000, maxMs: 30_000, noSpeechMs: 10_000 };

export type EndpointState = 'listening' | 'silence' | 'max' | 'nothing';

export function makeEndpointer(cfg: Partial<EndpointConfig> = {}) {
  const c = { ...ENDPOINT_DEFAULTS, ...cfg };
  let heard = false;
  let quietSince: number | null = null;
  return {
    /** elapsedMs since recording started; db = level, or undefined when not available. */
    update(elapsedMs: number, db?: number): EndpointState {
      if (elapsedMs >= c.maxMs) return 'max';
      if (db === undefined || Number.isNaN(db)) return 'listening';
      if (db >= c.speechDb) { heard = true; quietSince = null; }
      else if (db < c.silenceDb) quietSince ??= elapsedMs;
      else quietSince = null;
      if (heard && quietSince !== null && elapsedMs - quietSince >= c.silenceMs) return 'silence';
      if (!heard && elapsedMs >= c.noSpeechMs) return 'nothing';
      return 'listening';
    },
    get heardSpeech() { return heard; },
  };
}
