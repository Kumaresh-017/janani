/** Last 4 digits only: "••••3210". */
export function maskPhone(p: string): string {
  const d = String(p).replace(/\D/g, '');
  return d.length >= 4 ? `••••${d.slice(-4)}` : '••••';
}

// "+" then 10–14 digits, optionally spaced: an E.164 phone number inside free text.
const PHONE_IN_TEXT = /\+\d[\d ]{9,16}\d/g;

/** Replace every secret value with [secret] and every +E.164 number with its masked form. */
export function scrubText(s: string, secrets: readonly string[]): string {
  let out = s;
  for (const v of secrets) if (out.includes(v)) out = out.split(v).join('[secret]');
  return out.replace(PHONE_IN_TEXT, (m) => maskPhone(m));
}

const PHONE_KEY = /(^|_)(phone|to|from|number|msisdn)$/i;

/**
 * Deep copy with secrets scrubbed from all strings and phone-like keys masked.
 * Errors keep their type, message, stack and code. Depth-limited so logging never loops.
 */
export function scrubDeep(v: unknown, secrets: readonly string[], depth = 0): unknown {
  if (typeof v === 'string') return scrubText(v, secrets);
  if (v === null || typeof v !== 'object' || depth > 4) return v;
  if (v instanceof Error) {
    const e = v as Error & { code?: unknown; statusCode?: unknown };
    return {
      type: e.name,
      message: scrubText(e.message, secrets),
      stack: e.stack ? scrubText(e.stack, secrets) : undefined,
      code: e.code,
      statusCode: e.statusCode,
    };
  }
  if (Array.isArray(v)) return v.map((x) => scrubDeep(x, secrets, depth + 1));
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return `<${v.byteLength} bytes>`;
  // Leave Fastify's request/response objects to pino's own serializers.
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    out[k] = typeof x === 'string' && PHONE_KEY.test(k) ? maskPhone(x) : scrubDeep(x, secrets, depth + 1);
  }
  return out;
}


// Shared with the app's own network log.
export { scrubUrl } from '@janani/shared';
