/**
 * Where a spoken line comes from, best first (docs/architecture.md §5):
 * bundled clip (offline) → clip cached on the phone → live ElevenLabs /tts → the phone's own voice → text only.
 */
export type VoiceSource = 'bundled' | 'cache' | 'live' | 'device' | 'text';

export function voicePlan(o: {
  /** A bundled clip whose hash matches the current text. */
  hasClip: boolean;
  cached: boolean;
  online: boolean;
  /** Cloud TTS (ElevenLabs) can speak this language. */
  cloudVoice: boolean;
  /** The phone has a TTS voice for this language. */
  deviceVoice: boolean;
}): VoiceSource[] {
  const out: VoiceSource[] = [];
  if (o.hasClip) out.push('bundled');
  if (o.cached) out.push('cache');
  if (o.online && o.cloudVoice) out.push('live');
  if (o.deviceVoice) out.push('device');
  out.push('text');
  return out;
}
