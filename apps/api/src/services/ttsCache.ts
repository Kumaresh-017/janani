import { createHash } from 'node:crypto';
import type { LangCode } from '@janani/shared';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Where generated audio is kept. Supabase Storage in the app; a Map in tests. */
export interface BlobStore {
  exists(path: string): Promise<boolean>;
  put(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  signedUrl(path: string, expiresInSec: number): Promise<string>;
}

export function supabaseBlobStore(db: SupabaseClient, bucket: string): BlobStore {
  const b = () => db.storage.from(bucket);
  return {
    async exists(path) {
      const { data, error } = await b().exists(path);
      if (error && !/not.?found|404|400/i.test(`${error.message} ${(error as { status?: number }).status ?? ''}`)) {
        throw new Error(`storage exists failed: ${error.message}`);
      }
      return Boolean(data);
    },
    async put(path, bytes, contentType) {
      // upsert: two phones asking for the same line at once both succeed
      const { error } = await b().upload(path, bytes, { contentType, upsert: true, cacheControl: '31536000' });
      if (error) throw new Error(`storage upload failed: ${error.message}`);
    },
    async signedUrl(path, expiresInSec) {
      const { data, error } = await b().createSignedUrl(path, expiresInSec);
      if (error || !data) throw new Error(`storage sign failed: ${error?.message ?? 'no url'}`);
      return data.signedUrl;
    },
  };
}

export type TtsKeyInput = { text: string; lang: LangCode; model: string; speaker: string; pace: number };

/** Same text + voice settings → same file, so each line is paid for once. */
export function ttsPath(k: TtsKeyInput): string {
  const h = createHash('sha256')
    .update(JSON.stringify([k.text.normalize('NFC').trim(), k.lang, k.model, k.speaker, k.pace]))
    .digest('hex');
  return `${k.lang}/${h.slice(0, 2)}/${h}.mp3`;
}

export const TTS_URL_TTL_SEC = 24 * 60 * 60;

/**
 * Cached text-to-speech: look in Storage, else generate, store and sign.
 * Concurrent requests for the same line share one generation.
 */
export function makeTtsCache(store: BlobStore, generate: (k: TtsKeyInput) => Promise<Uint8Array>) {
  const inflight = new Map<string, Promise<{ url: string; cached: boolean }>>();
  const known = new Set<string>();

  return async (k: TtsKeyInput): Promise<{ url: string; cached: boolean; path: string }> => {
    const path = ttsPath(k);
    const running = inflight.get(path);
    if (running) return { ...(await running), path };
    const job = (async () => {
      const cached = known.has(path) || (await store.exists(path));
      if (!cached) {
        const mp3 = await generate(k);
        await store.put(path, mp3, 'audio/mpeg');
      }
      known.add(path);
      if (known.size > 20_000) known.clear();
      return { url: await store.signedUrl(path, TTS_URL_TTL_SEC), cached };
    })();
    inflight.set(path, job);
    try {
      return { ...(await job), path };
    } finally {
      inflight.delete(path);
    }
  };
}
