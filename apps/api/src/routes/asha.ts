import {
  addDays, checkSafety, chatUrgentSms, contentLang, eddFromMonths, gestation, inviteSms, isLangCode, LINES, todayIso,
  type LangCode,
} from '@janani/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { forbidden, HttpError, notConfigured } from '../lib/errors.js';
import { toBundle } from '../services/home.js';
import { callTwiml } from '../services/twilio.js';

const FAQS = Object.keys(LINES).filter((k) => /^faq\.[a-z]+\.[A-Za-z]+\.q$/.test(k)).map((k) => ({ id: k.slice(0, -2), q: LINES[k]!.en ?? '' }));
const uuid = z.string().uuid();

const STOP = new Set(['i', 'a', 'the', 'is', 'it', 'my', 'me', 'do', 'can', 'what', 'should', 'to', 'of', 'and', 'or', 'how', 'that', 'okay', 'normal', 'there', 'in', 'too', 'need', 'many', 'eat']);
const words = (t: string) => t.toLowerCase().match(/[a-z]+/g)?.filter((w) => w.length > 2 && !STOP.has(w)) ?? [];
/** Fallback router: the FAQ sharing the most words with her question; symptoms/medicines never answered. */
export function keywordAsk(q: string): import('../services/claude.js').AskResult {
  if (/\b(tablet|medicine|dose|pill|syrup|injection)s?\b/i.test(q) && !/iron|calcium/i.test(q)) return { faq: null, escalate: true, category: 'medicine' };
  const w = new Set(words(q));
  let best: { id: string; n: number } | null = null;
  for (const f of FAQS) {
    const n = words(f.q).filter((x) => w.has(x)).length;
    if (n > 0 && (!best || n > best.n)) best = { id: f.id, n };
  }
  return best ? { faq: best.id, escalate: false, category: 'faq' } : { faq: null, escalate: false, category: 'unknown' };
}

/**
 * ASHA side (docs/user-flows.md §6), chat both ways, Ask Janani and the weekly check-in (§5).
 * Rules decide safety; Claude only routes a question to a reviewed answer.
 */
export async function ashaRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { authenticate, events, sarvam, sms, push } = app.deps;
  const db = (): SupabaseClient => { if (!app.deps.db) throw notConfigured('the database'); return app.deps.db; };
  const limit = (max: number) => ({ rateLimit: { max, timeWindow: '1 minute' } });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are typed at each use
  const ok = (res: { data: unknown; error: { message: string } | null }): any => {
    if (res.error) throw new HttpError(502, 'db_error', res.error.message);
    return res.data;
  };

  function asha(req: FastifyRequest): string {
    if (req.user?.role !== 'asha' || !req.user.ashaId) throw forbidden('wrong_role', 'ASHA only');
    return req.user.ashaId;
  }
  async function herMother(req: FastifyRequest, motherId: string) {
    const a = asha(req);
    const m = ok(await db().from('mothers').select('id, asha_id, name, lang, phone').eq('id', motherId).maybeSingle());
    if (!m || m.asha_id !== a) throw new HttpError(404, 'no_mother', 'not your mother');
    return m as { id: string; asha_id: string; name: string | null; lang: string; phone: string | null };
  }
  /** The chat thread the caller may use: her own, or one of the ASHA's mothers. */
  async function thread(req: FastifyRequest, motherId?: string) {
    const u = req.user!;
    if (u.role === 'mother') {
      if (!u.motherId) throw new HttpError(409, 'consent_required', 'no registration');
      const m = ok(await db().from('mothers').select('id, name, lang, phone, asha_id, ashas!asha_id(id, name, lang, phone, user_id)').eq('id', u.motherId).single());
      return { m, role: 'mother' as const };
    }
    if (!motherId) throw new HttpError(400, 'mother_required', 'motherId');
    await herMother(req, motherId);
    const m = ok(await db().from('mothers').select('id, name, lang, phone, asha_id, ashas!asha_id(id, name, lang, phone, user_id)').eq('id', motherId).single());
    return { m, role: 'asha' as const };
  }
  const tokens = async (userIds: (string | null | undefined)[]) => {
    const ids = userIds.filter((x): x is string => !!x);
    if (!ids.length) return [];
    return (ok(await db().from('devices').select('expo_push_token').in('user_id', ids)) as { expo_push_token: string }[]).map((d) => d.expo_push_token);
  };
  async function alert(motherId: string, ashaId: string | null, type: string, severity: 'info' | 'warn' | 'urgent', payload: Record<string, unknown>) {
    ok(await db().from('alerts').insert({ mother_id: motherId, asha_id: ashaId, type, severity, payload }));
    if (ashaId && severity !== 'info') {
      const a = ok(await db().from('ashas').select('user_id').eq('id', ashaId).maybeSingle()) as { user_id: string | null } | null;
      const to = await tokens([a?.user_id]);
      if (to.length) void push.send({ to, title: 'Janani', body: 'A mother needs you. Open Janani.', data: { kind: type, motherId }, channelId: severity === 'urgent' ? 'sos' : 'default' });
    }
    await events.record({ kind: `alert.${type}`, channel: 'app', motherId, detail: { severity } });
  }

  // ── ASHA Today ────────────────────────────────────────────────────────────
  r.get('/asha/today', { preHandler: authenticate, config: limit(60) }, async (req) => {
    const a = asha(req);
    const today = todayIso();
    const me = ok(await db().from('ashas').select('id, name, lang, phc_id').eq('id', a).single());
    const mothers = ok(await db().from('mothers').select('id, name, village, edd, edd_verified, status, rch_status, lang, phone, consent_at')
      .eq('asha_id', a).order('name')) as { id: string; name: string | null; village: string | null; edd: string | null; edd_verified: boolean; status: string; rch_status: string; lang: string; phone: string | null; consent_at: string | null }[];
    const ids = mothers.map((m) => m.id);
    const [cks, alerts, unread, schemes] = ids.length ? await Promise.all([
      db().from('checkups').select('id, mother_id, kind, due_date').in('mother_id', ids).is('done_at', null).lte('due_date', addDays(today, 3)).order('due_date'),
      db().from('alerts').select('id, mother_id, type, severity, payload, created_at, ack_at').eq('asha_id', a).is('resolved_at', null).order('created_at', { ascending: false }).limit(50),
      db().from('chat_messages').select('mother_id, orig_text, created_at').in('mother_id', ids).eq('sender_role', 'mother').is('read_at', null).order('created_at', { ascending: false }),
      db().from('mother_schemes').select('mother_id, scheme_id, status').in('mother_id', ids).eq('status', 'eligible'),
    ]).then((rs) => rs.map(ok)) : [[], [], [], []];
    const name = new Map(mothers.map((m) => [m.id, m]));
    const visit = new Map<string, { motherId: string; name: string | null; village: string | null; reasons: string[] }>();
    const add = (id: string, why: string) => {
      const m = name.get(id); if (!m) return;
      const v = visit.get(id) ?? { motherId: id, name: m.name, village: m.village, reasons: [] };
      if (!v.reasons.includes(why)) v.reasons.push(why);
      visit.set(id, v);
    };
    for (const c of cks as { mother_id: string; kind: string; due_date: string }[]) add(c.mother_id, c.due_date < today ? `missed:${c.kind}` : `due:${c.kind}`);
    for (const m of mothers) {
      if (m.edd && gestation(m.edd, today).weeks >= 37 && gestation(m.edd, today).weeks < 43) add(m.id, 'term');
      if (m.consent_at && !m.edd_verified) add(m.id, 'verify');
    }
    const sos = (alerts as { type: string }[]).filter((x) => x.type === 'sos' || x.type === 'danger_sign' || x.type === 'self_harm');
    return {
      asha: me,
      emergencies: sos.map((x) => ({ ...x, name: name.get((x as unknown as { mother_id: string }).mother_id)?.name ?? null })),
      visits: [...visit.values()].sort((x, y) => (x.village ?? '').localeCompare(y.village ?? '')),
      paperwork: {
        rchMissing: mothers.filter((m) => m.consent_at && m.rch_status === 'none').map((m) => ({ motherId: m.id, name: m.name })),
        schemesPending: (schemes as { mother_id: string; scheme_id: string }[]).map((s) => ({ motherId: s.mother_id, name: name.get(s.mother_id)?.name ?? null, scheme: s.scheme_id })),
      },
      otherAlerts: (alerts as { type: string }[]).filter((x) => !sos.includes(x)).map((x) => ({ ...x, name: name.get((x as unknown as { mother_id: string }).mother_id)?.name ?? null })),
      unreadChats: (() => {
        const agg = new Map<string, { motherId: string; name: string | null; unread: number; lastText: string | null }>();
        // rows are newest-first, so the first row seen per mother is the latest snippet
        for (const u of unread as { mother_id: string; orig_text: string | null }[]) {
          const e = agg.get(u.mother_id) ?? { motherId: u.mother_id, name: name.get(u.mother_id)?.name ?? null, unread: 0, lastText: u.orig_text ?? null };
          e.unread += 1;
          agg.set(u.mother_id, e);
        }
        return [...agg.values()];
      })(),
      mothers: mothers.map((m) => ({ id: m.id, name: m.name, village: m.village, status: m.status, phone: m.phone, month: m.edd ? gestation(m.edd, today).month : null })),
    };
  });

  // ── Mother detail ─────────────────────────────────────────────────────────
  r.get('/asha/mothers/:id', { preHandler: authenticate, config: limit(60), schema: { params: z.object({ id: uuid }) } }, async (req) => {
    await herMother(req, req.params.id);
    const raw = await app.deps.home?.raw(req.params.id);
    if (!raw) throw new HttpError(404, 'no_mother', 'not found');
    const [alerts, visits, asks, log, m] = await Promise.all([
      db().from('alerts').select('id, type, severity, payload, created_at, ack_at, resolved_at').eq('mother_id', req.params.id).order('created_at', { ascending: false }).limit(20),
      db().from('visits').select('id, visited_at, note_text, summary').eq('mother_id', req.params.id).order('visited_at', { ascending: false }).limit(10),
      db().from('event_log').select('at, detail').eq('mother_id', req.params.id).eq('kind', 'ask.asked').order('at', { ascending: false }).limit(10),
      db().from('event_log').select('at, kind, channel, status').eq('mother_id', req.params.id).order('at', { ascending: false }).limit(40),
      db().from('mothers').select('phone, rch_number, lat, lng').eq('id', req.params.id).single(),
    ]).then((rs) => rs.map(ok));
    return { bundle: toBundle(raw), phone: (m as { phone: string | null }).phone, rchNumber: (m as { rch_number: string | null }).rch_number, alerts, visits, asks, timeline: log };
  });

  // ── Add mother (about 60 s) → SMS invite ──────────────────────────────────
  r.post('/asha/mothers', {
    preHandler: authenticate, config: limit(20),
    schema: { body: z.object({ name: z.string().trim().min(1).max(60), phone: z.string().regex(/^\+91[6-9]\d{9}$/), village: z.string().trim().max(60).optional(), months: z.number().int().min(1).max(9).optional(), lang: z.string().optional(), lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish() }) },
  }, async (req) => {
    const a = asha(req);
    const me = ok(await db().from('ashas').select('name, state, district, lang').eq('id', a).single()) as { name: string; state: string; district: string | null; lang: string };
    const lang = req.body.lang && isLangCode(req.body.lang) ? req.body.lang : me.lang;
    const edd = req.body.months ? eddFromMonths(req.body.months, todayIso()) : null;
    const ins = await db().from('mothers').insert({
      name: req.body.name, phone: req.body.phone, village: req.body.village ?? null, state: me.state, district: me.district, lang,
      lat: req.body.lat ?? null, lng: req.body.lng ?? null,
      edd, edd_source: edd ? 'months' : null, asha_id: a, invited_by: a, status: 'invited',
    }).select('id').single();
    if (ins.error?.code === '23505') throw new HttpError(409, 'phone_taken', 'this number is already registered');
    const row = ok(ins) as { id: string };
    const s = await sms.send(req.body.phone, inviteSms(lang as LangCode, req.body.name, me.name));
    await events.record({ kind: 'mother.invited', channel: 'sms', status: s.status, actorId: req.user!.id, motherId: row.id });
    return { id: row.id, sms: s.status };
  });

  // ── One-tap closers ───────────────────────────────────────────────────────
  r.post('/asha/mothers/:id/close', {
    preHandler: authenticate, config: limit(60),
    schema: {
      params: z.object({ id: uuid }),
      body: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('visit'), note: z.string().max(2000).optional() }),
        z.object({ kind: z.literal('checkup'), checkupId: uuid, values: z.record(z.string(), z.string().max(20)).optional() }),
        z.object({ kind: z.literal('rch'), number: z.string().trim().min(6).max(20) }),
        z.object({ kind: z.literal('scheme'), scheme: z.string().max(40), status: z.enum(['applied', 'received', 'not_eligible']) }),
        z.object({ kind: z.literal('date'), edd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
        z.object({ kind: z.literal('alert'), alertId: uuid }),
      ]),
    },
  }, async (req) => {
    const m = await herMother(req, req.params.id);
    const b = req.body;
    const id = m.id;
    if (b.kind === 'visit') {
      let summary: string | null = null;
      if (b.note && app.deps.claude) summary = await app.deps.claude.summarize([b.note]).catch(() => null);
      ok(await db().from('visits').insert({ mother_id: id, asha_id: m.asha_id, note_text: b.note ?? null, summary: summary ? { text: summary } : null }));
    } else if (b.kind === 'checkup') {
      const res = ok(await db().from('checkups').update({ done_at: new Date().toISOString(), verified_by: m.asha_id, ...(b.values ? { values: b.values } : {}) })
        .eq('id', b.checkupId).eq('mother_id', id).select('id'));
      if (!(res as unknown[]).length) throw new HttpError(404, 'no_checkup', 'not her check-up');
    } else if (b.kind === 'rch') {
      ok(await db().from('mothers').update({ rch_number: b.number, rch_status: 'registered' }).eq('id', id));
    } else if (b.kind === 'scheme') {
      ok(await db().from('mother_schemes').upsert({ mother_id: id, scheme_id: b.scheme, status: b.status, updated_by: req.user!.id }));
    } else if (b.kind === 'date') {
      ok(await db().from('mothers').update({ edd_verified: true, status: 'verified', ...(b.edd ? { edd: b.edd, edd_source: 'card' } : {}) }).eq('id', id));
    } else {
      ok(await db().from('alerts').update({ ack_at: new Date().toISOString(), ack_by: req.user!.id, resolved_at: new Date().toISOString() }).eq('id', b.alertId).eq('mother_id', id));
    }
    await events.record({ kind: `asha.${b.kind}`, channel: 'app', actorId: req.user!.id, motherId: id });
    return { ok: true };
  });

  // ── Chat (voice first: the phone sends the transcript from /stt) ─────────
  r.get('/chat', { preHandler: authenticate, config: limit(120), schema: { querystring: z.object({ motherId: uuid.optional() }) } }, async (req) => {
    const { m, role } = await thread(req, req.query.motherId);
    const msgs = ok(await db().from('chat_messages').select('id, sender_role, orig_lang, orig_text, translations, urgent, read_at, created_at')
      .eq('mother_id', m.id).order('created_at', { ascending: false }).limit(50)) as { id: string; sender_role: string; read_at: string | null }[];
    const unread = msgs.filter((x) => x.sender_role !== role && x.sender_role !== 'system' && !x.read_at).map((x) => x.id);
    if (unread.length) await db().from('chat_messages').update({ read_at: new Date().toISOString() }).in('id', unread);
    const ashaRow = (m as unknown as { ashas: { name: string } | null }).ashas;
    return { motherName: m.name, motherLang: m.lang, ashaName: ashaRow?.name ?? null, lang: role === 'mother' ? m.lang : ((m as unknown as { ashas: { lang: string } | null }).ashas?.lang ?? 'en'), messages: msgs.reverse() };
  });

  r.post('/chat/send', {
    preHandler: authenticate, config: limit(30),
    schema: { body: z.object({ motherId: uuid.optional(), text: z.string().trim().min(1).max(1000), lang: z.string(), urgent: z.boolean().optional() }) },
  }, async (req) => {
    const { m, role } = await thread(req, req.body.motherId);
    const ashaRow = (m as unknown as { ashas: { id: string; name: string; lang: string; user_id: string | null } | null }).ashas;
    const from = (isLangCode(req.body.lang) ? req.body.lang : 'en') as LangCode;
    const to = (role === 'mother' ? ashaRow?.lang ?? 'hi' : m.lang) as LangCode;
    // A mother's message is checked for danger signs first, on fixed rules (never the LLM).
    const safety = role === 'mother' ? checkSafety(req.body.text, from) : null;
    // Parity with /ask: a danger sign, an SOS (labour) or self-harm all make it urgent and raise an alert.
    const critical = safety?.kind === 'danger' || safety?.kind === 'sos' || safety?.kind === 'selfHarm';
    let translated = req.body.text;
    if (to !== from) translated = await sarvam.translate(req.body.text, from, to).catch(() => req.body.text);
    const urgent = !!req.body.urgent || !!critical;
    // Store both languages when they differ, so either side reads the message in their own language.
    const translations = to !== from ? { [from]: req.body.text, [to]: translated } : { [to]: translated };
    const row = ok(await db().from('chat_messages').insert({
      mother_id: m.id, sender_id: req.user!.id, sender_role: role, orig_lang: from, orig_text: req.body.text,
      translations, urgent,
    }).select('id, created_at').single());
    const target = role === 'mother' ? [ashaRow?.user_id] : [(ok(await db().from('mothers').select('user_id').eq('id', m.id).single()) as { user_id: string | null }).user_id];
    const toks = await tokens(target);
    if (toks.length) void push.send({ to: toks, title: 'Janani', body: role === 'mother' ? `${m.name ?? 'A mother'} sent a message` : 'Your ASHA sent a message', data: { kind: 'chat', motherId: m.id } });
    if (critical) {
      const type = safety!.kind === 'selfHarm' ? 'self_harm' : 'danger_sign';
      const payload = safety!.kind === 'danger' ? { category: safety!.category, from: 'chat' }
        : safety!.kind === 'sos' ? { category: 'labour', from: 'chat' } : { from: 'chat' };
      await alert(m.id, ashaRow?.id ?? null, type, 'urgent', payload);
    }
    await events.record({ kind: 'chat.sent', channel: 'app', actorId: req.user!.id, motherId: m.id, detail: { urgent } });
    return { ...row, danger: safety?.kind === 'danger' ? safety.category : null };
  });

  // ── Ask Janani ────────────────────────────────────────────────────────────
  r.post('/ask', { preHandler: authenticate, config: limit(20), schema: { body: z.object({ text: z.string().trim().min(1).max(500), lang: z.string() }) } }, async (req) => {
    const u = req.user!;
    if (u.role !== 'mother' || !u.motherId) throw forbidden('wrong_role', 'mothers ask');
    const lang = (isLangCode(req.body.lang) ? req.body.lang : 'en') as LangCode;
    const m = ok(await db().from('mothers').select('id, asha_id, edd').eq('id', u.motherId).single()) as { id: string; asha_id: string | null; edd: string | null };
    const safety = checkSafety(req.body.text, lang);
    if (safety?.kind === 'danger') {
      await alert(m.id, m.asha_id, 'danger_sign', 'urgent', { category: safety.category, from: 'ask' });
      return { danger: safety.category, faq: null, escalate: true, category: 'symptom' };
    }
    if (safety?.kind === 'sos') return { danger: 'labour', faq: null, escalate: true, category: 'symptom' };
    if (safety) {
      await alert(m.id, m.asha_id, safety.kind === 'selfHarm' ? 'self_harm' : 'question', 'urgent', { from: 'ask' });
      return { danger: null, safety: safety.kind, faq: null, escalate: true, category: 'symptom' };
    }
    const en = lang === 'en' ? req.body.text : await sarvam.translate(req.body.text, lang, 'en').catch(() => req.body.text);
    const next = ok(await db().from('checkups').select('kind, due_date').eq('mother_id', m.id).is('done_at', null).order('due_date').limit(1)) as { kind: string; due_date: string }[];
    const ctx = { faqs: FAQS, month: m.edd ? gestation(m.edd, todayIso()).month : null, nextCheckup: next[0] ? `${next[0].kind} on ${next[0].due_date}` : null };
    // Claude routes; with no Claude (no key, no credit, down) a keyword match over the same reviewed FAQs.
    const res = app.deps.claude
      ? await app.deps.claude.ask(en, ctx).catch((e) => { req.log.warn({ err: String(e).slice(0, 200) }, 'claude failed, keyword fallback'); return keywordAsk(en); })
      : keywordAsk(en);
    if (res.escalate) await alert(m.id, m.asha_id, 'question', 'warn', { category: res.category, text: en.slice(0, 300) });
    if (res.category === 'tell_asha' && res.message) {
      await db().from('chat_messages').insert({ mother_id: m.id, sender_id: u.id, sender_role: 'mother', orig_lang: 'en', orig_text: res.message, translations: {} });
    }
    // Kept so her ASHA sees what she asked (mother detail), never the audio.
    await events.record({ kind: 'ask.asked', channel: 'app', actorId: u.id, motherId: m.id, detail: { q: en.slice(0, 300), category: res.category, faq: res.faq } });
    return { danger: null, ...res };
  });

  // ── Weekly check-in ───────────────────────────────────────────────────────
  r.post('/checkins', {
    preHandler: authenticate, config: limit(10),
    schema: { body: z.object({ mood: z.enum(['good', 'okay', 'low']), answers: z.record(z.string(), z.string().max(80)).default({}), phoneTime: z.enum(['morning', 'afternoon', 'evening', 'night']).optional() }) },
  }, async (req) => {
    const u = req.user!;
    if (u.role !== 'mother' || !u.motherId) throw forbidden('wrong_role', 'mothers check in');
    const m = ok(await db().from('mothers').select('id, asha_id, edd').eq('id', u.motherId).single()) as { id: string; asha_id: string | null; edd: string | null };
    ok(await db().from('checkins').insert({ mother_id: m.id, week: m.edd ? gestation(m.edd, todayIso()).weeks : null, mood: req.body.mood, answers: req.body.answers }));
    if (req.body.phoneTime) await db().from('mothers').update({ phone_time_pref: req.body.phoneTime }).eq('id', m.id);
    if (req.body.mood === 'low') await alert(m.id, m.asha_id, 'low_mood', 'warn', {});
    return { ok: true };
  });
}

/**
 * Sweep work for chat and reminders (called from /jobs/sweep).
 * Urgent chat unread after CHAT_SMS_FALLBACK_MIN goes again as SMS; check-ups tomorrow get a push and a call.
 */
export async function chatAndReminderSweep(app: FastifyInstance, now = new Date()): Promise<{ chatSms: number; reminders: number }> {
  const db = app.deps.db;
  if (!db) return { chatSms: 0, reminders: 0 };
  const { sms, calls, push, events, config } = { ...app.deps, config: app.config };
  let chatSms = 0;
  let reminders = 0;
  const cutoff = new Date(now.getTime() - config.CHAT_SMS_FALLBACK_MIN * 60_000).toISOString();
  const late = (await db.from('chat_messages').select('id, mother_id, sender_role, orig_text, translations, mothers(name, lang, phone, ashas!asha_id(name, lang, phone))')
    .eq('urgent', true).is('read_at', null).is('sms_fallback_at', null).lt('created_at', cutoff).limit(20)).data ?? [];
  for (const msg of late as unknown as { id: string; mother_id: string; sender_role: string; orig_text: string; translations: Record<string, string>; mothers: { name: string; lang: string; phone: string | null; ashas: { name: string; lang: string; phone: string } | null } }[]) {
    const toMother = msg.sender_role === 'asha';
    const phone = toMother ? msg.mothers.phone : msg.mothers.ashas?.phone;
    const lang = (toMother ? msg.mothers.lang : msg.mothers.ashas?.lang ?? 'en') as LangCode;
    const claimed = (await db.from('chat_messages').update({ sms_fallback_at: now.toISOString() }).eq('id', msg.id).is('sms_fallback_at', null).select('id')).data ?? [];
    if (!phone || !claimed.length) continue;
    const r = await sms.send(phone, chatUrgentSms(lang, toMother ? msg.mothers.ashas?.name ?? 'ASHA' : msg.mothers.name, msg.translations[lang] ?? msg.orig_text));
    await events.record({ kind: 'chat.sms_fallback', channel: 'sms', status: r.status, motherId: msg.mother_id });
    chatSms++;
  }
  const tomorrow = addDays(todayIso(now), 1);
  const due = (await db.from('checkups').select('id, mother_id, kind, mothers(user_id, lang, phone)').eq('due_date', tomorrow).is('done_at', null).is('reminder_push_at', null).limit(50)).data ?? [];
  for (const c of due as unknown as { id: string; mother_id: string; mothers: { user_id: string | null; lang: string; phone: string | null } }[]) {
    const claimed = (await db.from('checkups').update({ reminder_push_at: now.toISOString() }).eq('id', c.id).is('reminder_push_at', null).select('id')).data ?? [];
    if (!claimed.length) continue;
    const toks = c.mothers.user_id ? ((await db.from('devices').select('expo_push_token').eq('user_id', c.mothers.user_id)).data ?? []).map((d) => d.expo_push_token as string) : [];
    if (toks.length) await push.send({ to: toks, title: 'Janani', body: '📅', data: { kind: 'remind', line: 'remind.checkupTomorrow' } });
    const lang = contentLang(c.mothers.lang as LangCode);
    if (c.mothers.phone) {
      const text = LINES['remind.checkupTomorrow']?.[lang] ?? LINES['remind.checkupTomorrow']?.en ?? '';
      const r = await calls.call(c.mothers.phone, callTwiml({ text, lang }));
      await events.record({ kind: 'remind.call', channel: 'call', status: r.status, motherId: c.mother_id });
    }
    reminders++;
  }
  return { chatSms, reminders };
}
