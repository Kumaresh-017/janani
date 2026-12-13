import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import {
  ancPlan, contactAddedSms, eddFromAnswers, extractOnboardingDetails, gestation, isApproximate, LANG_CODES, nextStep, remainingSteps, todayIso, toE164,
  type LangCode, type OnbState, type OnbStep,
} from '@janani/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { forbidden, HttpError, notConfigured } from '../lib/errors.js';
import { stripJpegMetadata } from '../lib/jpeg.js';
import { maskPhone } from '../lib/scrub.js';
import type { ContactRow, MotherRow, MotherStore } from '../services/mothers.js';

export const CONSENT_VERSION = 'v1';
const LADDER: OnbStep[] = ['months', 'lmpMonth', 'lmpPart', 'moving', 'belly'];
const Lang = z.enum(LANG_CODES);
const RELATIONS = ['husband', 'mother', 'motherInLaw', 'other'] as const;
const AUDIO = ['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg'];
// The app re-encodes card photos to JPEG; the server strips any metadata left (GPS!) before storing.
const IMAGES = ['image/jpeg'];

const Answer = z.discriminatedUnion('step', [
  z.object({ step: z.literal('doorA'), confirmed: z.boolean() }),
  z.object({ step: z.literal('name'), name: z.string().trim().min(1).max(60) }),
  z.object({ step: z.literal('months'), months: z.union([z.number().int().min(1).max(9), z.literal('unknown')]) }),
  z.object({ step: z.literal('lmpMonth'), month: z.union([z.number().int().min(1).max(12), z.literal('unknown')]) }),
  z.object({ step: z.literal('lmpPart'), part: z.enum(['early', 'middle', 'late']) }),
  z.object({ step: z.literal('moving'), value: z.boolean().nullable() }),
  z.object({ step: z.literal('belly'), value: z.boolean().nullable() }),
  z.object({ step: z.literal('first'), value: z.boolean().nullable() }),
  z.object({
    step: z.literal('place'), village: z.string().trim().min(1).max(80), district: z.string().max(80).nullish(),
    state: z.string().length(2).nullish(), lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(),
  }),
  z.object({ step: z.literal('landmark'), skipped: z.literal(true) }),
  z.object({ step: z.literal('asha'), ashaId: z.union([z.uuid(), z.literal('unknown')]) }),
  z.object({ step: z.literal('contact'), skipped: z.literal(true) }),
  z.object({ step: z.literal('card'), value: z.enum(['no', 'unsure']) }),
  z.object({ step: z.literal('shared'), value: z.boolean() }),
]);
export type OnbAnswer = z.infer<typeof Answer>;

const StepEnum = z.enum(['doorA', 'name', 'months', 'lmpMonth', 'lmpPart', 'moving', 'belly', 'first', 'place', 'landmark',
  'asha', 'contact', 'card', 'shared', 'done']);

const MeOut = z.object({
  role: z.enum(['mother', 'asha']),
  lang: z.string(),
  phone: z.string().nullable(),
  mother: z.object({
    id: z.string(), name: z.string().nullable(), village: z.string().nullable(), state: z.string().nullable(),
    month: z.number().nullable(), approx: z.boolean(), sharedPhone: z.boolean(), status: z.string(), onboarded: z.boolean(),
  }).nullable(),
  asha: z.object({ id: z.string(), name: z.string(), photoUrl: z.string().nullable() }).nullable(),
  onboarding: z.object({
    door: z.enum(['A', 'B']),
    consented: z.boolean(),
    next: StepEnum,
    remaining: z.number(),
    contacts: z.array(z.object({ name: z.string(), relation: z.string().nullable(), phone: z.string() })),
  }).nullable(),
});
type MeOut = z.infer<typeof MeOut>;

type Ob = {
  door?: 'A' | 'B'; confirmed?: boolean; notMe?: boolean; months?: number | 'unknown'; lmp?: { month: number; part?: 'early' | 'middle' | 'late' } | 'unknown';
  moving?: boolean | null; belly?: boolean | null; firstBaby?: boolean | null; landmark?: 'recorded' | 'skipped'; asha?: 'picked' | 'unknown';
  contact?: 'skipped'; card?: 'no' | 'unsure' | 'photo'; shared?: boolean; under18?: boolean;
};

const ob = (m: MotherRow): Ob => (m.onboarding ?? {}) as Ob;
const doorOf = (m: MotherRow): 'A' | 'B' => ob(m).door ?? (m.invited_by ? 'A' : 'B');

/** Her answers so far, from the columns (the ASHA's record) and the raw onboarding answers. */
export function onbState(m: MotherRow, contacts: number): OnbState {
  const o = ob(m);
  const door = doorOf(m);
  return {
    door,
    confirmed: o.confirmed,
    name: m.name,
    hasEdd: !!m.edd,
    months: o.months,
    lmp: o.lmp,
    moving: o.moving,
    belly: o.belly,
    firstBaby: m.gravida != null ? m.gravida === 1 : o.firstBaby,
    village: m.village,
    landmark: m.landmark_audio_url ? 'recorded' : o.landmark,
    asha: m.asha_id ? (door === 'A' ? 'linked' : 'picked') : o.asha === 'unknown' ? 'unknown' : undefined,
    contact: contacts > 0 ? 'added' : o.contact,
    cardKnown: m.edd_source === 'card' || m.rch_status === 'registered',
    card: m.mcp_photo_url ? 'photo' : o.card === 'photo' ? undefined : o.card,
    shared: o.shared,
  };
}

/** Changes to the row for one answer. Pure, so it is tested directly. */
export function applyAnswer(m: MotherRow, a: OnbAnswer, today: string): Partial<MotherRow> {
  const o = { ...ob(m) };
  const patch: Partial<MotherRow> = {};
  switch (a.step) {
    case 'doorA':
      if (a.confirmed) o.confirmed = true;
      else {
        // "Not me": the ASHA's record was for someone else. Start fresh as a new sign-up,
        // keeping only the ASHA link (she did add this phone number).
        Object.assign(o, { door: 'B', notMe: true, confirmed: undefined });
        Object.assign(patch, { name: null, village: null, district: null, lat: null, lng: null, lmp: null, edd: null,
          edd_source: null, gravida: null, landmark_audio_url: null });
      }
      break;
    case 'name': patch.name = a.name.replace(/\s+/g, ' '); break;
    case 'months': o.months = a.months; break;
    case 'lmpMonth': o.lmp = a.month === 'unknown' ? 'unknown' : { month: a.month }; break;
    case 'lmpPart':
      if (!o.lmp || o.lmp === 'unknown') throw new HttpError(409, 'out_of_order', 'lmpPart before lmpMonth');
      o.lmp = { ...o.lmp, part: a.part };
      break;
    case 'moving': o.moving = a.value; break;
    case 'belly': o.belly = a.value; break;
    case 'first':
      o.firstBaby = a.value;
      patch.gravida = a.value === true ? 1 : null;
      break;
    case 'place':
      Object.assign(patch, { village: a.village, district: a.district ?? m.district, state: a.state ?? m.state, lat: a.lat ?? m.lat, lng: a.lng ?? m.lng });
      break;
    case 'landmark': o.landmark = 'skipped'; break;
    case 'asha':
      if (a.ashaId === 'unknown') o.asha = 'unknown';
      else { o.asha = 'picked'; patch.asha_id = a.ashaId; }
      break;
    case 'contact': o.contact = 'skipped'; break;
    case 'card': o.card = a.value; break;
    case 'shared': o.shared = a.value; patch.shared_phone = a.value; break;
  }
  patch.onboarding = o;

  // The date ladder is finished once the next question is past it: work out the due date.
  const after = { ...m, ...patch };
  if (!after.edd && LADDER.includes(a.step) && !LADDER.includes(nextStep(onbState(after, 0)))) {
    const r = eddFromAnswers(o, today);
    if (r) Object.assign(patch, { edd: r.edd, lmp: r.lmp, edd_source: r.source, edd_verified: false });
  }
  return patch;
}

export async function onboardingRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { authenticate, events, sms } = app.deps;
  const store = (): MotherStore => {
    if (!app.deps.mothers) throw notConfigured('the database');
    return app.deps.mothers;
  };
  const mothersOnly = async (req: FastifyRequest) => {
    if (req.user?.role !== 'mother') throw forbidden('wrong_role', 'onboarding is for mothers');
  };
  const pre = [authenticate, mothersOnly];
  const limit = (max: number) => ({ rateLimit: { max, timeWindow: '1 minute' } });

  for (const types of [AUDIO, IMAGES]) {
    app.addContentTypeParser(types, { parseAs: 'buffer', bodyLimit: 10 * 1024 * 1024 }, (_q, body, done) => done(null, body));
  }

  async function view(req: FastifyRequest, m?: MotherRow | null): Promise<MeOut> {
    const user = req.user!;
    const s = store();
    const profile = await s.profile(user.id);
    if (user.role === 'asha') return { role: 'asha', lang: profile?.lang ?? 'en', phone: profile?.phone ? maskPhone(profile.phone) : null, mother: null, asha: null, onboarding: null };
    const mother = m === undefined ? await s.byUser(user.id) : m;
    const contacts: ContactRow[] = mother ? await s.contacts(mother.id) : [];
    const asha = mother?.asha_id ? await s.asha(mother.asha_id) : null;
    const state: OnbState = mother ? onbState(mother, contacts.length) : { door: 'B' };
    const today = todayIso();
    return {
      role: 'mother',
      lang: mother?.lang ?? profile?.lang ?? 'en',
      phone: profile?.phone ? maskPhone(profile.phone) : null,
      mother: mother && {
        id: mother.id, name: mother.name, village: mother.village, state: mother.state,
        month: mother.edd ? gestation(mother.edd, today).month : null,
        approx: mother.edd_source ? isApproximate(mother.edd_source, mother.edd_verified) : true,
        sharedPhone: mother.shared_phone, status: mother.status, onboarded: !!mother.onboarded_at,
      },
      asha: asha && { id: asha.id, name: asha.name, photoUrl: asha.photoUrl },
      onboarding: {
        door: state.door,
        consented: !!mother?.consent_at,
        next: nextStep(state),
        remaining: remainingSteps(state).length,
        contacts: contacts.map((c) => ({ name: c.name, relation: c.relation, phone: maskPhone(c.phone) })),
      },
    };
  }

  /** Finish once nothing is left: Door A becomes active; a self sign-up goes to her ASHA's Verify queue. */
  async function maybeFinish(req: FastifyRequest, m: MotherRow): Promise<MotherRow> {
    const s = store();
    if (m.onboarded_at) return m;
    const contacts = await s.contacts(m.id);
    if (nextStep(onbState(m, contacts.length)) !== 'done') return m;
    const done = await s.update(m.id, { onboarded_at: new Date().toISOString(), status: m.status === 'invited' ? 'active' : m.status });
    const door = doorOf(m);
    if (door === 'B' || !m.edd_verified) {
      await s.addAlert({ motherId: m.id, ashaId: m.asha_id, type: 'unverified', severity: 'info',
        payload: { door, eddSource: m.edd_source, notMe: !!ob(m).notMe, under18: !!ob(m).under18 } });
    }
    await events.record({ kind: 'onboarding.done', channel: 'app', actorId: req.user!.id, motherId: m.id, detail: { door } });
    return done;
  }

  async function addPlan(m: MotherRow) {
    const s = store();
    if (!m.lmp || (await s.checkupCount(m.id)) > 0) return;
    const facility = m.asha_id ? (await s.asha(m.asha_id))?.phcId ?? null : null;
    await s.addCheckups(m.id, ancPlan(m.lmp, todayIso()).map((c) => ({ ...c, facilityId: facility })));
  }

  async function mine(req: FastifyRequest): Promise<MotherRow> {
    const m = await store().byUser(req.user!.id);
    if (!m || !m.consent_at) throw new HttpError(409, 'consent_required', 'nothing is saved before she agrees');
    return m;
  }

  r.get('/me', { preHandler: authenticate, config: limit(60), schema: { response: { 200: MeOut } } }, (req) => view(req));

  // Direct phone registration/sign-in without SMS OTP: finds or creates the Supabase auth user
  // (firing handle_new_user to link ASHA/invited mother rows) and returns a genuine JWT session.
  r.post(
    '/auth/direct-login',
    {
      config: limit(20),
      schema: {
        body: z.object({ phone: z.string().regex(/^\+91\d{10}$/) }),
        response: { 200: z.object({ access_token: z.string(), refresh_token: z.string() }) },
      },
    },
    async (req) => {
      const db = app.deps.db;
      if (!db || !app.config.SUPABASE_URL) throw notConfigured('Supabase');
      const phone = req.body.phone;
      const password = randomBytes(24).toString('hex');

      const { data: existing } = await db.from('profiles').select('id').eq('phone', phone).maybeSingle();
      if (existing?.id) {
        const up = await db.auth.admin.updateUserById(existing.id, { password, phone_confirm: true });
        if (up.error) throw new HttpError(500, 'auth_failed', up.error.message);
      } else {
        const created = await db.auth.admin.createUser({ phone, password, phone_confirm: true });
        if (created.error) {
          // User may already exist in auth.users without a profiles row; look up and update password.
          const listed = await db.auth.admin.listUsers({ perPage: 1000 });
          const clean = phone.replace(/^\+/, '');
          const match = listed.data?.users.find((u) => u.phone === phone || u.phone === clean);
          if (!match) throw new HttpError(500, 'auth_failed', created.error.message);
          const up = await db.auth.admin.updateUserById(match.id, { password, phone_confirm: true });
          if (up.error) throw new HttpError(500, 'auth_failed', up.error.message);
        }
      }

      // Use an isolated client so signInWithPassword never mutates the shared service-role client.
      const authClient = createClient(app.config.SUPABASE_URL, app.config.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
      const signed = await authClient.auth.signInWithPassword({ phone, password });
      if (signed.error || !signed.data.session) {
        req.log.warn({ phone: maskPhone(phone), err: signed.error?.message }, 'direct-login failed');
        throw new HttpError(500, 'auth_failed', signed.error?.message ?? 'no session');
      }
      return { access_token: signed.data.session.access_token, refresh_token: signed.data.session.refresh_token };
    },
  );

  // Voice sign-up & ASHA add-mother: the phone sends a Sarvam STT transcript; Claude pulls name,
  // months, and optional phone (strict JSON, nulls when not clearly spoken). Never guesses.
  r.post(
    '/onboarding/voice-extract',
    {
      preHandler: authenticate,
      config: limit(20),
      schema: {
        body: z.object({ transcript: z.string().trim().min(1).max(1000) }),
        response: { 200: z.object({ name: z.string().nullable(), months: z.number().nullable(), phone: z.string().nullable().optional() }) },
      },
    },
    async (req) => {
      const fallback = extractOnboardingDetails(req.body.transcript);
      if (!app.deps.claude) return fallback;
      const llm = await app.deps.claude.extractOnboarding(req.body.transcript).catch((e) => {
        req.log.warn({ err: String(e).slice(0, 200) }, 'voice-extract failed, using deterministic fallback');
        return { name: null, months: null, phone: null };
      });
      return {
        name: llm.name ?? fallback.name,
        months: llm.months ?? fallback.months,
        phone: llm.phone ?? fallback.phone,
      };
    },
  );

  r.put(
    '/onboarding',
    {
      preHandler: pre,
      config: limit(60),
      schema: {
        body: z.object({
          lang: Lang.optional(),
          consent: z.object({ version: z.string().max(10), under18: z.boolean().optional(), guardianRelation: z.string().max(30).optional() }).optional(),
          answer: Answer.optional(),
        }),
        response: { 200: MeOut },
      },
    },
    async (req) => {
      const s = store();
      const user = req.user!;
      const { lang, consent, answer } = req.body;
      let m = await s.byUser(user.id);

      if (consent) {
        if (consent.version !== CONSENT_VERSION) throw new HttpError(409, 'consent_outdated', 'consent text changed', { current: CONSENT_VERSION });
        if (consent.under18 && !consent.guardianRelation) throw new HttpError(400, 'guardian_required', 'under 18 needs a guardian');
        const now = new Date().toISOString();
        const fields: Partial<MotherRow> = {
          consent_version: consent.version, consent_at: now,
          guardian_relation: consent.guardianRelation ?? null, guardian_consent_at: consent.guardianRelation ? now : null,
        };
        if (!m) {
          const profile = await s.profile(user.id);
          const defaultAsha = (await s.ashasNear({ state: null, lat: null, lng: null }))[0]?.id ?? null;
          m = await s.create({ ...fields, user_id: user.id, phone: profile?.phone ?? null, lang: lang ?? profile?.lang ?? 'en', asha_id: defaultAsha, status: 'active',
            onboarding: { door: 'B', under18: !!consent.under18 } });
          await events.record({ kind: 'onboarding.started', channel: 'app', actorId: user.id, motherId: m.id, detail: { door: 'B' } });
        } else {
          m = await s.update(m.id, { ...fields, onboarding: { ...ob(m), under18: !!consent.under18 } });
          await events.record({ kind: 'consent.given', channel: 'app', actorId: user.id, motherId: m.id, detail: { door: doorOf(m), guardian: !!consent.guardianRelation } });
        }
      }
      if (!m || !m.consent_at) throw new HttpError(409, 'consent_required', 'nothing is saved before she agrees');

      if (lang && lang !== m.lang) {
        m = await s.update(m.id, { lang });
        await s.setProfileLang(user.id, lang);
      }
      if (answer) {
        if (answer.step === 'asha' && answer.ashaId !== 'unknown' && !(await s.asha(answer.ashaId))) {
          throw new HttpError(400, 'unknown_asha', 'no such ASHA');
        }
        const before = m;
        m = await s.update(m.id, applyAnswer(m, answer, todayIso()));
        if (!before.edd && m.edd) await addPlan(m);
        if (answer.step === 'doorA' && !answer.confirmed) {
          await s.addAlert({ motherId: m.id, ashaId: m.asha_id, type: 'unverified', severity: 'warn', payload: { notMe: true } });
          await events.record({ kind: 'onboarding.not_me', channel: 'app', actorId: user.id, motherId: m.id });
        }
        m = await maybeFinish(req, m);
      }
      return view(req, m);
    },
  );

  r.post(
    '/onboarding/contact',
    {
      preHandler: pre,
      config: limit(10),
      schema: {
        body: z.object({ name: z.string().trim().min(1).max(60), relation: z.enum(RELATIONS), phone: z.string().max(20) }),
        response: { 200: z.object({ sms: z.enum(['sent', 'skipped_unverified', 'not_configured', 'failed']), me: MeOut }) },
      },
    },
    async (req) => {
      const s = store();
      let m = await mine(req);
      const phone = req.body.phone.trim().startsWith('+') ? req.body.phone.replace(/[^\d+]/g, '') : toE164(req.body.phone);
      if (!phone || !/^\+[1-9]\d{7,14}$/.test(phone)) throw new HttpError(400, 'invalid_phone', 'not a phone number');
      const existing = await s.contacts(m.id);
      if (existing.some((c) => c.phone === phone)) throw new HttpError(409, 'duplicate_contact', 'already added');
      const { id } = await s.addContact(m.id, { name: req.body.name, relation: req.body.relation, phone, priority: existing.length + 1 });

      const res = await sms.send(phone, contactAddedSms(m.lang as LangCode, m.name ?? ''));
      if (res.status === 'sent') await s.markContactNotified(id);
      await events.record({
        kind: res.status === 'sent' ? 'sms.sent' : res.status === 'skipped_unverified' ? 'twilio.skipped_unverified' : 'sms.failed',
        channel: 'sms', status: res.status, actorId: req.user!.id, motherId: m.id,
        detail: { purpose: 'contact_added', to: phone, ...(res.status === 'failed' ? { code: res.code } : {}) },
      });
      m = await maybeFinish(req, m);
      return { sms: res.status, me: await view(req, m) };
    },
  );

  r.post(
    '/onboarding/file',
    {
      preHandler: pre,
      config: limit(10),
      schema: {
        querystring: z.object({ kind: z.enum(['landmark', 'card']) }),
        response: { 200: MeOut },
      },
    },
    async (req) => {
      const s = store();
      const m = await mine(req);
      const body = req.body as Buffer | undefined;
      const mime = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
      const { kind } = req.query;
      const want = kind === 'landmark' ? AUDIO : IMAGES;
      if (!want.includes(mime)) throw new HttpError(415, 'unsupported_media_type', `${kind} needs ${want.join(', ')}`);
      if (!Buffer.isBuffer(body) || body.length < 800) throw new HttpError(400, 'empty_file', 'file is empty');
      if (kind === 'landmark' && body.length > 5 * 1024 * 1024) throw new HttpError(413, 'too_large', 'recording over 5 MB');
      let file = body;
      if (kind === 'card') {
        const clean = stripJpegMetadata(body);
        if (!clean) throw new HttpError(415, 'unsupported_media_type', 'card needs a JPEG photo');
        file = clean;
      }

      const ext = { 'audio/mpeg': 'mp3', 'image/jpeg': 'jpg' }[mime] ?? 'm4a';
      const path = `${m.id}/${kind === 'landmark' ? 'landmark' : 'mcp-card'}-${Date.now()}.${ext}`;
      await s.putFile(kind === 'landmark' ? 'voice' : 'papers', path, file, mime);
      const o = { ...ob(m), ...(kind === 'landmark' ? { landmark: 'recorded' } : { card: 'photo' }) };
      let row = await s.update(m.id, kind === 'landmark' ? { landmark_audio_url: path, onboarding: o } : { mcp_photo_url: path, onboarding: o });
      await events.record({ kind: `upload.${kind}`, channel: 'app', actorId: req.user!.id, motherId: m.id, detail: { bytes: file.length, mime } });
      row = await maybeFinish(req, row);
      return view(req, row);
    },
  );

  r.get(
    '/onboarding/ashas',
    {
      preHandler: pre,
      config: limit(30),
      schema: {
        querystring: z.object({ lat: z.coerce.number().optional(), lng: z.coerce.number().optional() }),
        response: { 200: z.object({ ashas: z.array(z.object({ id: z.string(), name: z.string(), photoUrl: z.string().nullable(), village: z.string().nullable(), distanceKm: z.number().nullable() })) }) },
      },
    },
    async (req) => {
      const m = await mine(req);
      const lat = req.query.lat ?? m.lat;
      const lng = req.query.lng ?? m.lng;
      const ashas = await store().ashasNear({ state: m.state, lat, lng });
      return { ashas: ashas.map(({ phcId: _p, ...a }) => ({ ...a, distanceKm: a.distanceKm == null ? null : Math.round(a.distanceKm) })) };
    },
  );

  r.get(
    '/onboarding/place',
    {
      preHandler: pre,
      config: limit(20),
      schema: {
        querystring: z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }),
        response: { 200: z.object({ place: z.object({ village: z.string(), district: z.string().nullable(), state: z.string(), distanceKm: z.number() }).nullable() }) },
      },
    },
    async (req) => ({ place: await store().placeNear(req.query.lat, req.query.lng) }),
  );
}
