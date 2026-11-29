/** 32-bit FNV-1a over UTF-8 bytes. Must match fnv1a() in scripts/generate-audio.py. */
export function textHash(text: string): string {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(text)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
