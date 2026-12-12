import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Live-location link token for /loc/:token (sent by SMS to the ASHA and family).
 * Payload: the SOS id (16 bytes) + expiry in Unix seconds (4 bytes), base64url;
 * then a truncated HMAC-SHA256 (16 bytes). About 50 characters, so the SMS stays short.
 * Nothing secret is inside; the database is still checked (resolved SOS = expired link).
 */
const SIG_BYTES = 16;

const b64 = (b: Buffer) => b.toString('base64url');

function sign(secret: string, payload: Buffer): Buffer {
  return createHmac('sha256', secret).update('janani-loc-v1').update(payload).digest().subarray(0, SIG_BYTES);
}

export function makeLocToken(secret: string, sosId: string, expiresAt: Date): string {
  if (!secret) throw new Error('LOC_TOKEN_SECRET is empty');
  const id = Buffer.from(sosId.replace(/-/g, ''), 'hex');
  if (id.length !== 16) throw new Error('sosId must be a uuid');
  const exp = Buffer.alloc(4);
  exp.writeUInt32BE(Math.floor(expiresAt.getTime() / 1000));
  const payload = Buffer.concat([id, exp]);
  return `${b64(payload)}.${b64(sign(secret, payload))}`;
}

export type LocTokenCheck = { ok: true; sosId: string; expiresAt: Date } | { ok: false; reason: 'invalid' | 'expired'; sosId?: string };

export function readLocToken(secret: string, token: string, now: Date = new Date()): LocTokenCheck {
  if (!secret || typeof token !== 'string' || token.length > 120) return { ok: false, reason: 'invalid' };
  const [p, s] = token.split('.');
  if (!p || !s) return { ok: false, reason: 'invalid' };
  const payload = Buffer.from(p, 'base64url');
  const got = Buffer.from(s, 'base64url');
  if (payload.length !== 20 || got.length !== SIG_BYTES) return { ok: false, reason: 'invalid' };
  if (!timingSafeEqual(got, sign(secret, payload))) return { ok: false, reason: 'invalid' };
  const hex = payload.subarray(0, 16).toString('hex');
  const sosId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const expiresAt = new Date(payload.readUInt32BE(16) * 1000);
  if (expiresAt.getTime() <= now.getTime()) return { ok: false, reason: 'expired', sosId };
  return { ok: true, sosId, expiresAt };
}
