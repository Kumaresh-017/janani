import { SOS_CATEGORIES } from '@janani/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { forbidden, HttpError, notConfigured } from '../lib/errors.js';
import type { SosEngine, SosRow, SosStore } from '../services/sos.js';

const Coord = { lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100_000).nullable().optional() };
const Id = z.object({ id: z.string().uuid() });

/**
 * SOS (docs/user-flows.md §3). The phone generates the id, so the outbox can replay a start
 * safely. Rules only, no LLM. Every step is written to event_log by the engine.
 */
export async function sosRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { authenticate } = app.deps;
  const parts = (): { store: SosStore; sos: SosEngine } => {
    if (!app.deps.sosStore || !app.deps.sos) throw notConfigured('the database');
    return { store: app.deps.sosStore, sos: app.deps.sos };
  };
  const limit = (max: number) => ({ rateLimit: { max, timeWindow: '1 minute' } });

  async function motherId(req: FastifyRequest): Promise<string> {
    if (req.user?.role !== 'mother') throw forbidden('wrong_role', 'SOS is started by a mother');
    if (req.user.motherId) return req.user.motherId;
    // The directory cache can still hold {motherId:null} from just before she finished onboarding,
    // which would 403 her first SOS. Fall back to the live row keyed by her user id.
    const mother = app.deps.mothers ? await app.deps.mothers.byUser(req.user.id) : null;
    if (!mother) throw forbidden('wrong_role', 'SOS is started by a mother');
    req.user.motherId = mother.id;
    return mother.id;
  }

  /** The SOS, if the caller is its mother or her ASHA. */
  async function visible(req: FastifyRequest, id: string): Promise<{ row: SosRow; by: 'mother' | 'asha' }> {
    const { store } = parts();
    const row = await store.get(id);
    if (!row) throw new HttpError(404, 'no_sos', 'not found');
    const u = req.user!;
    if (u.role === 'mother' && u.motherId === row.mother_id) return { row, by: 'mother' };
    if (u.role === 'asha' && u.ashaId) {
      const ctx = await store.context(row.mother_id);
      if (ctx?.asha?.id === u.ashaId) return { row, by: 'asha' };
    }
    throw new HttpError(404, 'no_sos', 'not found');
  }

  r.post(
    '/sos',
    {
      preHandler: authenticate,
      config: limit(10),
      schema: {
        body: z.object({
          id: z.string().uuid(),
          category: z.enum(SOS_CATEGORIES),
          lat: Coord.lat.nullable().optional(),
          lng: Coord.lng.nullable().optional(),
          accuracy: Coord.accuracy,
          startedOffline: z.boolean().optional(),
          simSmsSent: z.number().int().min(0).max(10).optional(),
          startedAt: z.string().datetime().optional(),
        }),
      },
    },
    async (req) => {
      const { sos } = parts();
      const mid = await motherId(req);
      const b = req.body;
      // A start replayed from the outbox may be hours old; never backdate into the future.
      const startedAt = b.startedAt && Date.parse(b.startedAt) < Date.now() ? b.startedAt : undefined;
      let started;
      try {
        started = await sos.start(mid, req.user!.id, { ...b, startedAt });
      } catch (e) {
        if ((e as { code?: string }).code === 'conflict') throw new HttpError(409, 'conflict', 'id in use');
        throw e;
      }
      // Answer within ~2.5 s with whatever has gone out; the phone polls for the rest.
      await Promise.race([started.fanOut, new Promise((res) => setTimeout(res, 2500))]);
      const row = (await parts().store.get(started.row.id)) ?? started.row;
      return { ...(await sos.view(row, started.ctx)), created: started.created };
    },
  );

  r.get('/sos/open', { preHandler: authenticate, config: limit(60) }, async (req) => {
    const { store, sos } = parts();
    const row = await store.open(await motherId(req));
    return { sos: row ? await sos.view(row) : null };
  });

  r.get('/sos/:id', { preHandler: authenticate, config: limit(120), schema: { params: Id } }, async (req) => {
    const { row, by } = await visible(req, req.params.id);
    const view = await parts().sos.view(row);
    if (by !== 'asha') return view;
    // Her ASHA also gets who, where and her plan (never shown to anyone else).
    const { store } = parts();
    const [ctx, ping] = await Promise.all([store.context(row.mother_id), store.latestPing(row.id)]);
    const at = ping ?? (row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng, accuracy: row.accuracy_m, at: row.created_at } : null);
    return { ...view, motherId: row.mother_id, mother: ctx ? { name: ctx.mother.name, phone: ctx.mother.phone, village: ctx.mother.village } : null, at };
  });

  r.post(
    '/sos/:id/location',
    { preHandler: authenticate, config: limit(30), schema: { params: Id, body: z.object(Coord) } },
    async (req) => {
      const { row, by } = await visible(req, req.params.id);
      if (by !== 'mother') throw forbidden('wrong_role', 'only she shares her location');
      if (row.status === 'resolved') return { ok: false };
      await parts().sos.ping(row, { lat: req.body.lat, lng: req.body.lng, accuracy: req.body.accuracy ?? null });
      return { ok: true };
    },
  );

  r.post('/sos/:id/ack', { preHandler: authenticate, config: limit(20), schema: { params: Id } }, async (req) => {
    const { row, by } = await visible(req, req.params.id);
    if (by !== 'asha') throw forbidden('wrong_role', 'only her ASHA acknowledges');
    return parts().sos.view(await parts().sos.ack(row, req.user!.id));
  });

  r.post(
    '/sos/:id/resolve',
    {
      preHandler: authenticate,
      config: limit(20),
      schema: { params: Id, body: z.object({ outcome: z.enum(['reached_facility', 'resolved_at_home', 'referred', 'false_alarm', 'other']) }) },
    },
    async (req) => {
      const { row, by } = await visible(req, req.params.id);
      if (by === 'mother' && !['reached_facility', 'resolved_at_home', 'false_alarm'].includes(req.body.outcome)) {
        throw new HttpError(400, 'invalid_request', 'outcome not available to her');
      }
      return parts().sos.view(await parts().sos.resolve(row, req.user!.id, req.body.outcome, by));
    },
  );

  // Push tokens (both roles). Registered after login; removed on sign-out.
  r.post(
    '/devices',
    {
      preHandler: authenticate,
      config: limit(10),
      schema: { body: z.object({ token: z.string().regex(/^Expo(nent)?PushToken\[.+\]$/).max(200), platform: z.enum(['android', 'ios']), appVersion: z.string().max(40).nullable().optional() }) },
    },
    async (req) => {
      if (!app.deps.devices) throw notConfigured('the database');
      await app.deps.devices.register(req.user!.id, { token: req.body.token, platform: req.body.platform, appVersion: req.body.appVersion ?? null });
      return { ok: true };
    },
  );
  r.delete(
    '/devices',
    { preHandler: authenticate, config: limit(10), schema: { body: z.object({ token: z.string().max(200) }) } },
    async (req) => {
      if (!app.deps.devices) throw notConfigured('the database');
      await app.deps.devices.forget(req.user!.id, req.body.token);
      return { ok: true };
    },
  );
}
