import { chatAndReminderSweep } from './asha.js';
import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { HttpError, notConfigured } from '../lib/errors.js';

/** Constant-time check of the x-jobs-secret header that pg_cron sends. */
export function checkJobsSecret(req: FastifyRequest, secret: string) {
  if (!secret) throw notConfigured('JOBS_SECRET');
  const got = Buffer.from(String(req.headers['x-jobs-secret'] ?? ''));
  const want = Buffer.from(secret);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw new HttpError(401, 'unauthorized', 'bad jobs secret');
}

/**
 * pg_cron calls POST /jobs/sweep every minute (supabase/migrations/…_cron_sweep.sql).
 * M3: authenticates and answers the periodic sweep trigger.
 * Runs SOS escalation (M7); reminders and chat SMS fallback join in M9.
 */
export async function jobsRoutes(app: FastifyInstance) {
  app.post('/jobs/sweep', async (req) => {
    checkJobsSecret(req, app.config.JOBS_SECRET);
    const started = Date.now();
    const ran: string[] = [];
    // SOS escalation first: nobody acknowledged in time → call again, family, PHC.
    // Each job gets its own try/catch so one failing does not skip the other.
    if (app.deps.sos) {
      try {
        const n = await app.deps.sos.escalate();
        ran.push(`sos:${n}`);
      } catch (err) {
        req.log.error({ err }, 'sos escalation failed');
        ran.push('sos:error');
      }
    }
    if (app.deps.db) {
      try {
        const c = await chatAndReminderSweep(app);
        ran.push(`chat:${c.chatSms}`, `remind:${c.reminders}`);
      } catch (err) {
        req.log.error({ err }, 'chat/reminder sweep failed');
        ran.push('chat:error');
      }
    }
    req.log.debug({ ran, ms: Date.now() - started }, 'sweep');
    return { ok: true, ran };
  });
}
