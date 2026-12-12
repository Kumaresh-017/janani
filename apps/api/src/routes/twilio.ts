import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { twilioSignatureValid } from '../services/twilio.js';

/**
 * Twilio call status callbacks (only requested when PUBLIC_API_BASE_URL is public https).
 * The signature is checked against the public URL, so a forged callback cannot change an SOS.
 */
export async function twilioRoutes(app: FastifyInstance) {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 64 * 1024 }, (_req, body, done) => {
    const out: Record<string, string> = {};
    for (const [k, v] of new URLSearchParams(String(body))) out[k] = v;
    done(null, out);
  });

  const Query = z.object({ sos: z.string().uuid(), key: z.string().regex(/^call\.[a-z0-9.]+$/).max(40) });

  // Public callback (Twilio, no login): key the limit by client IP so a random Authorization
  // header can't open a fresh per-token bucket and bypass it.
  app.post('/twilio/status', { config: { rateLimit: { max: 300, timeWindow: '1 minute', keyGenerator: (req) => `ip:${req.ip}` } } }, async (req, reply) => {
    const params = (req.body ?? {}) as Record<string, string>;
    const url = `${app.config.PUBLIC_API_BASE_URL.replace(/\/$/, '')}${req.url}`;
    if (!twilioSignatureValid(app.config.TWILIO_AUTH_TOKEN, url, params, req.headers['x-twilio-signature'] as string | undefined)) {
      throw new HttpError(403, 'bad_signature', 'twilio signature did not match');
    }
    const q = Query.safeParse(req.query);
    const store = app.deps.sosStore;
    if (!q.success || !store) return reply.code(204).send();
    const row = await store.get(q.data.sos);
    const status = String(params.CallStatus ?? '').slice(0, 20);
    const prev = row?.channels?.[q.data.key];
    if (!row || !prev || !status) return reply.code(204).send();
    await store.addChannels(row.id, { [q.data.key]: { ...prev, status, at: new Date().toISOString() } });
    if (['completed', 'no-answer', 'busy', 'failed', 'canceled'].includes(status)) {
      await app.deps.events.record({
        kind: `call.${status}`, channel: 'call', status, motherId: row.mother_id, sosId: row.id,
        detail: { key: q.data.key, to: prev.to, durationSec: Number(params.CallDuration ?? 0) || undefined },
      });
    }
    return reply.code(204).send();
  });
}
