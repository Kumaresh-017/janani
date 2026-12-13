import { isLangCode, type LangCode } from '@janani/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { forbidden, HttpError, notConfigured } from '../lib/errors.js';
import { stripJpegMetadata } from '../lib/jpeg.js';
import { reportTarget, toBundle, type HomeStore } from '../services/home.js';
import type { MotherRow, MotherStore } from '../services/mothers.js';
import { detectScriptLang, hasTargetScript } from '../services/translate.js';

const PlanItem = z.enum(['transport', 'companion', 'money', 'hospital', 'bloodDonor']);

/**
 * Home for a mother (docs/user-flows.md §2): one bundle for the whole screen (the phone keeps
 * it for offline use), plus the few things she changes from Home: a check-up done, her
 * birth plan, and photos of her papers. Every change answers with the new bundle.
 */
export async function homeRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { authenticate, events } = app.deps;
  const stores = (): { home: HomeStore; mothers: MotherStore } => {
    if (!app.deps.home || !app.deps.mothers) throw notConfigured('the database');
    return { home: app.deps.home, mothers: app.deps.mothers };
  };
  const limit = (max: number) => ({ rateLimit: { max, timeWindow: '1 minute' } });
  // Photos arrive as raw bytes; their metadata is stripped below before storing.
  app.addContentTypeParser(['image/jpeg', 'image/png', 'image/heic', 'image/webp'], { parseAs: 'buffer', bodyLimit: 10 * 1024 * 1024 }, (_q, body, done) => done(null, body));

  async function mine(req: FastifyRequest): Promise<MotherRow> {
    if (req.user?.role !== 'mother') throw forbidden('wrong_role', 'Home is for mothers');
    const m = await stores().mothers.byUser(req.user.id);
    if (!m || !m.consent_at) throw new HttpError(409, 'consent_required', 'no registration yet');
    return m;
  }
  async function trForMother(text: string | null | undefined, targetLang: LangCode): Promise<string | null> {
    const clean = text?.trim();
    if (!clean) return text ?? null;
    const src = detectScriptLang(clean, 'en');
    if (src === targetLang && (targetLang === 'en' || hasTargetScript(clean, targetLang))) return clean;
    if (src === targetLang) return clean;
    return app.deps.sarvam.translate(clean, src, targetLang).catch(() => clean);
  }

  async function bundle(motherId: string, overrideLang?: string) {
    const raw = await stores().home.raw(motherId);
    if (!raw) throw new HttpError(404, 'no_mother', 'registration not found');
    const motherLang: LangCode =
      overrideLang && isLangCode(overrideLang)
        ? overrideLang
        : (isLangCode(raw.mother.lang) ? raw.mother.lang : 'en');
    if (overrideLang && isLangCode(overrideLang) && overrideLang !== raw.mother.lang) {
      raw.mother.lang = motherLang;
      void stores().mothers.update(motherId, { lang: motherLang }).catch(() => {});
    }
    const b = toBundle(raw);
    if (b.asha?.name) {
      b.asha = { ...b.asha, name: (await trForMother(b.asha.name, motherLang)) ?? b.asha.name };
    }
    if (b.plan.hospital?.value) {
      b.plan.hospital = { ...b.plan.hospital, value: await trForMother(b.plan.hospital.value, motherLang) };
    }
    if (b.contacts[0]?.name) {
      const first = b.contacts[0];
      b.contacts = [
        { ...first, name: (await trForMother(first.name, motherLang)) ?? first.name },
        ...b.contacts.slice(1),
      ];
    }
    return b;
  }

  r.get('/home', {
    preHandler: authenticate, config: limit(60),
    schema: { querystring: z.object({ lang: z.string().optional() }) },
  }, async (req) => bundle((await mine(req)).id, req.query.lang));

  r.post(
    '/checkups/:id/done',
    { preHandler: authenticate, config: limit(20), schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req) => {
      const m = await mine(req);
      if (!(await stores().home.checkupDone(m.id, req.params.id))) throw new HttpError(404, 'no_checkup', 'not her check-up');
      // She says she went; her ASHA confirms it on her side (verified_by stays empty).
      await events.record({ kind: 'checkup.done', channel: 'app', actorId: req.user!.id, motherId: m.id, detail: { checkupId: req.params.id, by: 'mother' } });
      return bundle(m.id);
    },
  );

  r.put(
    '/plan/:item',
    {
      preHandler: authenticate,
      config: limit(30),
      schema: {
        params: z.object({ item: PlanItem }),
        body: z.object({ status: z.enum(['missing', 'pending', 'confirmed']), value: z.string().trim().max(80).nullable() }),
      },
    },
    async (req) => {
      const m = await mine(req);
      await stores().home.setPlan(m.id, req.params.item, req.body.status, req.body.value || null);
      await events.record({ kind: 'plan.updated', channel: 'app', actorId: req.user!.id, motherId: m.id, detail: { item: req.params.item, status: req.body.status } });
      return bundle(m.id);
    },
  );

  r.post(
    '/papers',
    {
      preHandler: authenticate,
      config: limit(10),
      schema: { querystring: z.object({ kind: z.enum(['card', 'report', 'insurance']), checkupId: z.string().uuid().optional() }) },
    },
    async (req) => {
      const m = await mine(req);
      const { home, mothers } = stores();
      const mime = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
      const body = req.body as Buffer | undefined;
      if (mime !== 'image/jpeg') throw new HttpError(415, 'unsupported_media_type', 'papers need a JPEG photo');
      if (!Buffer.isBuffer(body) || body.length < 800) throw new HttpError(400, 'empty_file', 'file is empty');
      // Phone photos carry the GPS position of her home: strip it before storing.
      const file = stripJpegMetadata(body);
      if (!file) throw new HttpError(415, 'unsupported_media_type', 'not a JPEG photo');

      const { kind } = req.query;
      let checkupId: string | null = null;
      if (kind === 'report') {
        // Verify the check-up is hers BEFORE uploading, so a bad id never stores an orphan file.
        const checkups = (await home.raw(m.id))?.checkups ?? [];
        checkupId = req.query.checkupId ?? reportTarget(checkups);
        if (!checkupId) throw new HttpError(409, 'no_checkup', 'no check-up to attach the report to');
        if (!checkups.some((c) => c.id === checkupId)) throw new HttpError(404, 'no_checkup', 'not her check-up');
      }
      const path = `${m.id}/${kind}-${Date.now()}.jpg`;
      await mothers.putFile('papers', path, file, mime);
      if (kind === 'card') await mothers.update(m.id, { mcp_photo_url: path });
      else if (kind === 'insurance') await home.addInsurancePhoto(m.id, path);
      else if (!(await home.addReport(m.id, checkupId!, path))) throw new HttpError(404, 'no_checkup', 'not her check-up');
      await events.record({ kind: `upload.${kind}`, channel: 'app', actorId: req.user!.id, motherId: m.id, detail: { bytes: file.length, ...(checkupId ? { checkupId } : {}) } });
      return bundle(m.id);
    },
  );

  r.get(
    '/papers/url',
    { preHandler: authenticate, config: limit(60), schema: { querystring: z.object({ ref: z.string().min(3).max(200) }) } },
    async (req) => {
      const m = await mine(req);
      // Only her own papers; a lightweight ownership check instead of building the whole bundle.
      if (!(await stores().home.hasPaper(m.id, req.query.ref))) throw new HttpError(404, 'no_paper', 'not her paper');
      return { url: await stores().home.signedUrl(req.query.ref, 300) };
    },
  );
}
