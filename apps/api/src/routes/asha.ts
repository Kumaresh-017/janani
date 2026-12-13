import {
  addDays, checkSafety, chatUrgentSms, contentLang, eddFromMonths, extractAshaVisitFallback, gestation, inviteSms, isLangCode,
  LANG_CODES, LINES, mergeVisitExtract, moneyYouCanGet, rchTypeFromGravida, SCHEMES, schemeText, todayIso,
  type AshaVisitExtracted, type KnownFacts, type LangCode, type RchType, type StateCode,
} from '@janani/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { forbidden, HttpError, notConfigured } from '../lib/errors.js';
import { persistVerifiedVisit, resolveLocalizedVisitValue } from '../services/ashaVisit.js';
import type { SchemeChatEligibility, SchemeChatProfile, SchemeChatResult, SchemeChatTurn } from '../services/claude.js';
import { toBundle } from '../services/home.js';
import { loadGovernmentSchemesScript } from '../services/schemeScript.js';
import { detectScriptLang, hasTargetScript, needsRetranslation } from '../services/translate.js';
import { callTwiml } from '../services/twilio.js';

const FAQS = Object.keys(LINES).filter((k) => /^faq\.[a-z]+\.[A-Za-z]+\.q$/.test(k)).map((k) => ({ id: k.slice(0, -2), q: LINES[k]!.en ?? '' }));
const uuid = z.string().uuid();

const STOP = new Set(['i', 'a', 'the', 'is', 'it', 'my', 'me', 'do', 'can', 'what', 'should', 'to', 'of', 'and', 'or', 'how', 'that', 'okay', 'normal', 'there', 'in', 'too', 'need', 'many', 'eat']);
const words = (t: string) => t.toLowerCase().match(/[a-z]+/g)?.filter((w) => w.length > 2 && !STOP.has(w)) ?? [];
const SCHEME_KEYWORDS = /\b(scheme|schemes|yojana|money|cash|benefit|benefits|government|govt|pmmvy|matru|vandana|modi|jssk|jsy|suraksha|muthulakshmi|prasooti|araike|mathrupoorna|madilu|sambal|shramik|free delivery|hospital fee|pay at hospital|documents?|apply|bank account|aadhaar|anganwadi|bpl|ration card)\b/i;

const LANG_DEFAULT_STATE: Partial<Record<LangCode, StateCode>> = {
  ta: 'TN',
  kn: 'KA',
  mr: 'MH',
  hi: 'MP',
};

/** Fallback router: the FAQ sharing the most words with her question; symptoms/medicines never answered. */
export function keywordAsk(q: string): import('../services/claude.js').AskResult {
  if (/\b(tablet|medicine|dose|pill|syrup|injection)s?\b/i.test(q) && !/iron|calcium/i.test(q)) return { faq: null, escalate: true, category: 'medicine' };
  if (SCHEME_KEYWORDS.test(q)) return { faq: null, escalate: false, category: 'scheme' };
  const w = new Set(words(q));
  let best: { id: string; n: number } | null = null;
  for (const f of FAQS) {
    const n = words(f.q).filter((x) => w.has(x)).length;
    if (n > 0 && (!best || n > best.n)) best = { id: f.id, n };
  }
  return best ? { faq: best.id, escalate: false, category: 'faq' } : { faq: null, escalate: false, category: 'unknown' };
}

function buildSchemeFallbackReply(schemes: SchemeChatEligibility[], lang: LangCode): SchemeChatResult {
  const top = schemes.slice(0, 3);
  if (!top.length) {
    return {
      reply: LINES['ask.dontKnow']?.[lang] ?? LINES['ask.dontKnow']?.en ?? 'Please ask your ASHA worker about government schemes available for you.',
      handoffToAsha: false,
    };
  }
  const lines = top.map((s) => {
    const orig = SCHEMES.find((x) => x.id === s.id);
    if (orig) return `${schemeText(orig, 'name', lang)}: ${schemeText(orig, 'say', lang)}`;
    return `${s.name}: ${s.benefit}`;
  });
  return { reply: lines.join('\n'), handoffToAsha: false };
}

/**
 * ASHA side (docs/user-flows.md §6), chat both ways, Ask Janani and the weekly check-in (§5).
 * Rules decide safety; Claude only routes a question to a reviewed answer.
 */
export async function ashaRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { authenticate, events, voice, sms, push } = app.deps;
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

  /** Translates free-text (name, village, hospital, contact, chat snippet) into `targetLang` when scripts/languages differ. */
  async function trForViewer(text: string | null | undefined, hintLang: string | null | undefined, targetLang: LangCode): Promise<string | null> {
    const clean = text?.trim();
    if (!clean) return text ?? null;
    const hint: LangCode = hintLang && isLangCode(hintLang) ? hintLang : 'en';
    const src = detectScriptLang(clean, hint);
    if (src === targetLang && (targetLang === 'en' || hasTargetScript(clean, targetLang))) return clean;
    if (src === targetLang) return clean;
    return voice.translate(clean, src, targetLang).catch(() => clean);
  }

  // ── ASHA Today ────────────────────────────────────────────────────────────
  r.get('/asha/today', {
    preHandler: authenticate, config: limit(60),
    schema: { querystring: z.object({ lang: z.string().optional() }) },
  }, async (req) => {
    const a = asha(req);
    const today = todayIso();
    const me = ok(await db().from('ashas').select('id, name, lang, phc_id, district, village_ids').eq('id', a).single()) as {
      id: string; name: string; lang: string; phc_id: string | null; district: string | null; village_ids: string[] | null;
    };
    const ashaLang: LangCode = req.query.lang && isLangCode(req.query.lang)
      ? req.query.lang
      : (isLangCode(me.lang) ? me.lang : 'en');
    if (req.query.lang && isLangCode(req.query.lang) && req.query.lang !== me.lang) {
      void db().from('profiles').update({ lang: ashaLang }).eq('id', req.user!.id);
      void db().from('ashas').update({ lang: ashaLang }).eq('id', a);
    }
    const mothers = ok(await db().from('mothers')
      .select('id, name, age, village, edd, edd_verified, status, rch_status, rch_number, gravida, live_children, facts, lang, phone, consent_at')
      .eq('asha_id', a).order('name')) as {
      id: string; name: string | null; age: number | null; village: string | null; edd: string | null; edd_verified: boolean;
      status: string; rch_status: string; rch_number: string | null; gravida: number | null; live_children: number | null;
      facts: Record<string, unknown> | null; lang: string; phone: string | null; consent_at: string | null;
    }[];
    const ids = mothers.map((m) => m.id);
    const [allCks, alerts, unread, schemes, plans, activeSos, checkins, contacts] = ids.length ? await Promise.all([
      db().from('checkups').select('id, mother_id, kind, due_date, done_at').in('mother_id', ids).order('due_date'),
      db().from('alerts').select('id, mother_id, type, severity, payload, created_at, ack_at').eq('asha_id', a).is('resolved_at', null).order('created_at', { ascending: false }).limit(50),
      db().from('chat_messages').select('mother_id, orig_lang, orig_text, translations, created_at').in('mother_id', ids).eq('sender_role', 'mother').is('read_at', null).order('created_at', { ascending: false }),
      db().from('mother_schemes').select('mother_id, scheme_id, status').in('mother_id', ids).eq('status', 'eligible'),
      db().from('birth_plan').select('mother_id, item, status, value').in('mother_id', ids),
      db().from('sos_events').select('id, mother_id, category, status, created_at').in('mother_id', ids).neq('status', 'resolved').order('created_at', { ascending: false }),
      db().from('checkins').select('mother_id, created_at').in('mother_id', ids).order('created_at', { ascending: false }).limit(200),
      db().from('emergency_contacts').select('mother_id, name, phone, priority').in('mother_id', ids).order('priority'),
    ]).then((rs) => rs.map(ok)) : [[], [], [], [], [], [], [], []];

    // Translate mother names & villages into the ASHA's language once so every section renders in `ashaLang`.
    const localizedMothers = await Promise.all(
      mothers.map(async (m) => {
        const [locName, locVillage] = await Promise.all([
          trForViewer(m.name, m.lang, ashaLang),
          trForViewer(m.village, m.lang, ashaLang),
        ]);
        return { ...m, name: locName, village: locVillage };
      }),
    );

    const name = new Map(localizedMothers.map((m) => [m.id, m]));
    const visit = new Map<string, { motherId: string; name: string | null; village: string | null; reasons: string[] }>();
    const add = (id: string, why: string) => {
      const m = name.get(id); if (!m) return;
      const v = visit.get(id) ?? { motherId: id, name: m.name, village: m.village, reasons: [] };
      if (!v.reasons.includes(why)) v.reasons.push(why);
      visit.set(id, v);
    };
    const dueCutoff = addDays(today, 3);
    const cksByMother = new Map<string, { id: string; kind: string; due_date: string; done_at: string | null }[]>();
    for (const c of allCks as { id: string; mother_id: string; kind: string; due_date: string; done_at: string | null }[]) {
      const list = cksByMother.get(c.mother_id) ?? [];
      list.push(c);
      cksByMother.set(c.mother_id, list);
      if (!c.done_at && c.due_date <= dueCutoff) add(c.mother_id, c.due_date < today ? `missed:${c.kind}` : `due:${c.kind}`);
    }
    for (const m of mothers) {
      if (m.edd && gestation(m.edd, today).weeks >= 37 && gestation(m.edd, today).weeks < 43) add(m.id, 'term');
      if (m.consent_at && !m.edd_verified) add(m.id, 'verify');
    }

    const planCountByMother = new Map<string, number>();
    const hospitalByMother = new Map<string, string>();
    for (const p of plans as { mother_id: string; item: string; status: string; value: string | null }[]) {
      if (p.status !== 'missing' || p.value) {
        planCountByMother.set(p.mother_id, (planCountByMother.get(p.mother_id) ?? 0) + 1);
      }
      if (p.item === 'hospital' && p.value) {
        hospitalByMother.set(p.mother_id, p.value);
      }
    }
    const primaryContactByMother = new Map<string, { name: string; phone: string }>();
    for (const c of contacts as { mother_id: string; name: string; phone: string; priority: number }[]) {
      if (!primaryContactByMother.has(c.mother_id)) {
        primaryContactByMother.set(c.mother_id, { name: c.name, phone: c.phone });
      }
    }
    const sosByMother = new Map<string, { id: string; category: string; created_at: string }>();
    for (const s of activeSos as { id: string; mother_id: string; category: string; created_at: string }[]) {
      if (!sosByMother.has(s.mother_id)) sosByMother.set(s.mother_id, s);
    }
    const lastTalkByMother = new Map<string, string>();
    for (const ci of checkins as { mother_id: string; created_at: string }[]) {
      if (!lastTalkByMother.has(ci.mother_id)) lastTalkByMother.set(ci.mother_id, ci.created_at);
    }

    const typedAlerts = alerts as { id: string; mother_id: string; type: string; severity: string; payload: Record<string, unknown>; created_at: string; ack_at: string | null }[];
    const dangerAlertsByMother = new Map<string, string[]>();
    for (const al of typedAlerts) {
      if (al.type === 'danger_sign' || al.type === 'sos') {
        const list = dangerAlertsByMother.get(al.mother_id) ?? [];
        const signs = Array.isArray(al.payload?.signs) ? (al.payload.signs as string[]) : [];
        const single = typeof al.payload?.sign === 'string' ? al.payload.sign : typeof al.payload?.category === 'string' ? al.payload.category : null;
        for (const s of [...signs, ...(single ? [single] : [])]) {
          if (s && !list.includes(s)) list.push(s);
        }
        dangerAlertsByMother.set(al.mother_id, list);
      }
    }

    const sos = typedAlerts.filter((x) => x.type === 'sos' || x.type === 'danger_sign' || x.type === 'self_harm');
    const todayMs = new Date(`${today}T00:00:00Z`).getTime();
    const unreadChats = await (async () => {
      const agg = new Map<string, { motherId: string; name: string | null; unread: number; lastText: string | null; origLang?: string; translated?: string | null }>();
      // rows are newest-first, so the first row seen per mother is the latest snippet
      for (const u of unread as { mother_id: string; orig_lang?: string; orig_text: string | null; translations?: Record<string, string> | null }[]) {
        if (!agg.has(u.mother_id)) {
          const cached = u.translations?.[ashaLang] ?? null;
          agg.set(u.mother_id, {
            motherId: u.mother_id,
            name: name.get(u.mother_id)?.name ?? null,
            unread: 1,
            lastText: u.orig_text ?? null,
            origLang: u.orig_lang,
            translated: cached,
          });
        } else {
          agg.get(u.mother_id)!.unread += 1;
        }
      }
      return Promise.all(
        [...agg.values()].map(async (item) => {
          let lastText = item.lastText;
          if (lastText) {
            const src = item.origLang && isLangCode(item.origLang) ? item.origLang : detectScriptLang(lastText, 'en');
            if (item.translated && !needsRetranslation(lastText, src, ashaLang, item.translated)) {
              lastText = item.translated;
            } else {
              lastText = await trForViewer(lastText, src, ashaLang);
            }
          }
          return { motherId: item.motherId, name: item.name, unread: item.unread, lastText };
        }),
      );
    })();

    const mothersOut = await Promise.all(
      localizedMothers.map(async (m) => {
        const g = m.edd ? gestation(m.edd, today) : null;
        const mCks = cksByMother.get(m.id) ?? [];
        const doneCks = mCks.filter((c) => c.done_at).sort((x, y) => (y.done_at ?? '').localeCompare(x.done_at ?? ''));
        const openCks = mCks.filter((c) => !c.done_at).sort((x, y) => x.due_date.localeCompare(y.due_date));
        const lastCheckupAt = doneCks[0]?.done_at ? doneCks[0].done_at.slice(0, 10) : null;
        const nextCheckupAt = openCks[0]?.due_date ?? null;
        const daysSinceLast = lastCheckupAt ? Math.round((todayMs - new Date(`${lastCheckupAt}T00:00:00Z`).getTime()) / 86_400_000) : null;
        const hasOverdueCheckup = openCks.some((c) => c.due_date < today) || (daysSinceLast !== null && daysSinceLast > 90);
        const factsDanger = Array.isArray(m.facts?.dangerSigns) ? (m.facts.dangerSigns as string[]) : [];
        const alertDanger = dangerAlertsByMother.get(m.id) ?? [];
        const dangerSigns = [...new Set([...factsDanger, ...alertDanger.filter((s) => !(s === 'pre_eclampsia' && factsDanger.length > 0))])];
        const conditions = Array.isArray(m.facts?.conditions) ? (m.facts.conditions as string[]) : [];
        const activeSosRow = sosByMother.get(m.id) ?? null;
        const rchType: RchType | null =
          m.facts?.rchType === 'new' || m.facts?.rchType === 'existing'
            ? m.facts.rchType
            : m.rch_number && m.gravida != null
              ? rchTypeFromGravida(m.gravida)
              : null;
        const rawHospital = hospitalByMother.get(m.id) ?? null;
        const resolvedHospital = resolveLocalizedVisitValue(m.facts, 'nearbyHospital', ashaLang, rawHospital);
        const nearbyHospital = await trForViewer(resolvedHospital, m.lang, ashaLang);
        const rawContact = primaryContactByMother.get(m.id) ?? null;
        const resolvedContactName = rawContact
          ? (resolveLocalizedVisitValue(m.facts, 'emergencyContactName', ashaLang, rawContact.name) ?? rawContact.name)
          : null;
        const primaryContact = rawContact
          ? {
              name: (await trForViewer(resolvedContactName, m.lang, ashaLang)) ?? rawContact.name,
              phone: rawContact.phone,
            }
          : null;
        return {
          id: m.id,
          name: m.name,
          age: m.age,
          village: m.village,
          status: m.status,
          phone: m.phone,
          edd: m.edd,
          month: g ? g.month : null,
          weeks: g ? g.weeks : null,
          rchStatus: m.rch_status,
          rchNumber: m.rch_number,
          rchType,
          gravida: m.gravida,
          firstPregnancy: (m.gravida ?? 1) <= 1,
          nearbyHospital,
          primaryContact,
          hasActiveSos: !!activeSosRow,
          activeSosId: activeSosRow?.id ?? null,
          activeSosAt: activeSosRow?.created_at ?? null,
          dangerSigns,
          conditions,
          planCount: planCountByMother.get(m.id) ?? 0,
          lastCheckupAt,
          nextCheckupAt,
          hasOverdueCheckup,
          lastTalkAt: lastTalkByMother.get(m.id) ?? null,
        };
      }),
    );

    return {
      asha: { id: me.id, name: me.name, lang: ashaLang, district: me.district, villageIds: me.village_ids ?? [] },
      emergencies: sos.map((x) => ({ ...x, name: name.get(x.mother_id)?.name ?? null })),
      visits: [...visit.values()].sort((x, y) => (x.village ?? '').localeCompare(y.village ?? '')),
      paperwork: {
        rchMissing: localizedMothers.filter((m) => m.consent_at && m.rch_status === 'none').map((m) => ({ motherId: m.id, name: m.name })),
        schemesPending: (schemes as { mother_id: string; scheme_id: string }[]).map((s) => ({ motherId: s.mother_id, name: name.get(s.mother_id)?.name ?? null, scheme: s.scheme_id })),
      },
      otherAlerts: typedAlerts.filter((x) => !sos.includes(x)).map((x) => ({ ...x, name: name.get(x.mother_id)?.name ?? null })),
      allAlerts: typedAlerts.map((x) => {
        const m = name.get(x.mother_id);
        return { ...x, name: m?.name ?? null, village: m?.village ?? null, phone: m?.phone ?? null };
      }),
      unreadChats,
      mothers: mothersOut,
    };
  });

  // ── Mother detail ─────────────────────────────────────────────────────────
  r.get('/asha/mothers/:id', {
    preHandler: authenticate, config: limit(60),
    schema: { params: z.object({ id: uuid }), querystring: z.object({ lang: z.string().optional() }) },
  }, async (req) => {
    const owned = await herMother(req, req.params.id);
    const raw = await app.deps.home?.raw(req.params.id);
    if (!raw) throw new HttpError(404, 'no_mother', 'not found');
    const [alerts, visits, asks, log, m, contacts, checkins, ashaRow] = await Promise.all([
      db().from('alerts').select('id, type, severity, payload, created_at, ack_at, resolved_at').eq('mother_id', req.params.id).order('created_at', { ascending: false }).limit(20),
      db().from('visits').select('id, visited_at, note_text, summary').eq('mother_id', req.params.id).order('visited_at', { ascending: false }).limit(10),
      db().from('event_log').select('at, detail').eq('mother_id', req.params.id).eq('kind', 'ask.asked').order('at', { ascending: false }).limit(10),
      db().from('event_log').select('at, kind, channel, status').eq('mother_id', req.params.id).order('at', { ascending: false }).limit(40),
      db().from('mothers').select('phone, age, gravida, live_children, rch_number, facts, lat, lng').eq('id', req.params.id).single(),
      db().from('emergency_contacts').select('name, relation, phone, priority').eq('mother_id', req.params.id).order('priority'),
      db().from('checkins').select('id, week, mood, answers, created_at').eq('mother_id', req.params.id).order('created_at', { ascending: false }).limit(10),
      db().from('ashas').select('lang').eq('id', owned.asha_id).maybeSingle(),
    ]).then((rs) => rs.map(ok));
    const motherRow = m as { phone: string | null; age: number | null; gravida: number | null; live_children: number | null; rch_number: string | null; facts: Record<string, unknown> | null };
    const dbAshaLang = (ashaRow as { lang?: string } | null)?.lang;
    const ashaLang: LangCode = req.query.lang && isLangCode(req.query.lang)
      ? req.query.lang
      : (dbAshaLang && isLangCode(dbAshaLang) ? dbAshaLang : 'en');
    const bundle = toBundle(raw);
    bundle.mother.name = await trForViewer(bundle.mother.name, raw.mother.lang, ashaLang);
    bundle.mother.village = await trForViewer(bundle.mother.village, raw.mother.lang, ashaLang);
    if (bundle.plan.hospital) {
      const hVal = resolveLocalizedVisitValue(motherRow.facts, 'nearbyHospital', ashaLang, bundle.plan.hospital.value);
      bundle.plan.hospital = {
        ...bundle.plan.hospital,
        value: await trForViewer(hVal, raw.mother.lang, ashaLang),
      };
    }
    const typedContacts = await Promise.all(
      (contacts as { name: string; relation: string | null; phone: string; priority: number }[]).map(async (c, idx) => {
        const baseName = idx === 0
          ? (resolveLocalizedVisitValue(motherRow.facts, 'emergencyContactName', ashaLang, c.name) ?? c.name)
          : c.name;
        return { ...c, name: (await trForViewer(baseName, raw.mother.lang, ashaLang)) ?? baseName };
      }),
    );
    return {
      bundle,
      phone: motherRow.phone,
      age: motherRow.age,
      gravida: motherRow.gravida,
      rchNumber: motherRow.rch_number,
      facts: motherRow.facts ?? {},
      emergencyContacts: typedContacts,
      checkins,
      alerts,
      visits,
      asks,
      timeline: log,
    };
  });

  // ── ASHA first-visit voice extraction & partial merge ────────────────────
  r.post('/asha/mothers/:id/visit-extract', {
    preHandler: authenticate, config: limit(30),
    schema: {
      params: z.object({ id: uuid }),
      body: z.object({
        transcript: z.string().trim().min(1).max(2000),
        lang: z.enum(LANG_CODES).optional(),
        mode: z.enum(['initial', 'followup', 'correction']).default('initial'),
        existing: z.object({
          rchNumber: z.string().nullable().optional(),
          emergencyContactName: z.string().nullable().optional(),
          emergencyContactPhone: z.string().nullable().optional(),
          nearbyHospital: z.string().nullable().optional(),
          gravida: z.number().int().min(1).max(15).nullable().optional(),
        }).optional(),
      }),
    },
  }, async (req) => {
    await herMother(req, req.params.id);
    const { transcript, lang, mode, existing } = req.body;
    const srcLang: LangCode = lang ?? detectScriptLang(transcript, 'en');
    // Translate the ASHA's voice transcript to English first so Claude (and the deterministic fallback) extract accurately.
    const englishTranscript =
      srcLang === 'en'
        ? transcript
        : await voice.translate(transcript, srcLang, 'en').catch((e) => {
            req.log.warn({ err: String(e).slice(0, 200), from: srcLang }, 'visit-extract translate to en failed, using original');
            return transcript;
          });

    const fallbackEn = extractAshaVisitFallback(englishTranscript);
    const fallbackOrig = englishTranscript !== transcript ? extractAshaVisitFallback(transcript) : {};
    const fallback: Partial<AshaVisitExtracted> = {
      rchNumber: fallbackEn.rchNumber ?? fallbackOrig.rchNumber ?? null,
      emergencyContactPhone: fallbackEn.emergencyContactPhone ?? fallbackOrig.emergencyContactPhone ?? null,
      nearbyHospital: fallbackEn.nearbyHospital ?? fallbackOrig.nearbyHospital ?? null,
      gravida: fallbackEn.gravida ?? fallbackOrig.gravida ?? null,
    };

    let incoming: Partial<AshaVisitExtracted> = fallback;
    if (app.deps.claude) {
      const llm = await app.deps.claude
        .extractAshaVisit(englishTranscript, { lang: 'en', existing, mode })
        .catch((e): Partial<AshaVisitExtracted> => {
          req.log.warn({ err: String(e).slice(0, 200) }, 'visit-extract failed, using deterministic fallback');
          return {};
        });
      incoming = {
        rchNumber: llm.rchNumber ?? fallback.rchNumber ?? null,
        emergencyContactName: llm.emergencyContactName ?? fallback.emergencyContactName ?? null,
        emergencyContactPhone: llm.emergencyContactPhone ?? fallback.emergencyContactPhone ?? null,
        nearbyHospital: llm.nearbyHospital ?? fallback.nearbyHospital ?? null,
        gravida: llm.gravida ?? fallback.gravida ?? null,
      };
    }

    // Translate extracted hospital back to the ASHA's selected language for display in her review card.
    if (incoming.nearbyHospital && lang && lang !== 'en') {
      incoming.nearbyHospital = (await trForViewer(incoming.nearbyHospital, 'en', lang)) ?? incoming.nearbyHospital;
    }

    const merged = mergeVisitExtract(existing, incoming);
    req.log.info(
      { from: srcLang, englishTranscript: englishTranscript.slice(0, 300), extracted: merged.extracted, missing: merged.missingFields },
      'visit-extract completed',
    );
    return { ...merged, englishTranscript };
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
        z.object({
          kind: z.literal('verify_visit'),
          rchNumber: z.string().trim().min(4).max(30),
          emergencyContactName: z.string().trim().max(80).optional(),
          emergencyContactPhone: z.string().trim().min(10).max(20),
          nearbyHospital: z.string().trim().min(1).max(120),
          gravida: z.number().int().min(1).max(15),
          noteText: z.string().max(2000).optional(),
          ashaLang: z.enum(LANG_CODES).optional(),
        }),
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
    } else if (b.kind === 'verify_visit') {
      const [ashaRow, motherRow] = await Promise.all([
        db().from('ashas').select('lang').eq('id', m.asha_id).maybeSingle(),
        db().from('mothers').select('facts').eq('id', id).maybeSingle(),
      ]).then((rs) => rs.map(ok));
      const rawAshaLang = b.ashaLang ?? (ashaRow as { lang?: string } | null)?.lang ?? 'en';
      const ashaLang: LangCode = isLangCode(rawAshaLang) ? rawAshaLang : 'en';
      const motherLang: LangCode = isLangCode(m.lang) ? m.lang : 'en';
      const saved = await persistVerifiedVisit(
        db(),
        {
          voice,
          claude: app.deps.claude,
          warn: (msg, meta) => req.log.warn(meta ?? {}, msg),
        },
        {
          motherId: id,
          ashaId: m.asha_id,
          ashaLang,
          motherLang,
          existingFacts: ((motherRow as { facts?: Record<string, unknown> | null } | null)?.facts ?? {}) as Record<string, unknown>,
          rchNumber: b.rchNumber,
          emergencyContactName: b.emergencyContactName,
          emergencyContactPhone: b.emergencyContactPhone,
          nearbyHospital: b.nearbyHospital,
          gravida: b.gravida,
          noteText: b.noteText,
        },
      );
      await events.record({ kind: 'asha.verify_visit', channel: 'app', actorId: req.user!.id, motherId: id, detail: { rchType: saved.rchType, gravida: saved.gravida } });
      return { ok: true, status: 'verified' as const, ...saved };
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

  // ── Language preference sync (both Mother & ASHA) ────────────────────────
  r.put('/me/lang', {
    preHandler: authenticate, config: limit(30),
    schema: { body: z.object({ lang: z.enum(LANG_CODES) }) },
  }, async (req) => {
    const u = req.user!;
    const { lang } = req.body;
    ok(await db().from('profiles').update({ lang }).eq('id', u.id));
    if (u.role === 'asha' && u.ashaId) {
      ok(await db().from('ashas').update({ lang }).eq('id', u.ashaId));
    } else if (u.role === 'mother' && u.motherId) {
      ok(await db().from('mothers').update({ lang }).eq('id', u.motherId));
    }
    return { ok: true, lang };
  });

  // ── Chat (voice first: real-time translated Mother ↔ ASHA) ───────────────
  r.get('/chat', {
    preHandler: authenticate, config: limit(120),
    schema: { querystring: z.object({ motherId: uuid.optional(), lang: z.string().optional() }) },
  }, async (req) => {
    const { m, role } = await thread(req, req.query.motherId);
    const ashaRow = (m as unknown as { ashas: { id: string; name: string; lang: string } | null }).ashas;
    const dbLang = role === 'mother' ? m.lang : (ashaRow?.lang ?? 'en');
    const viewerLang = (req.query.lang && isLangCode(req.query.lang)
      ? req.query.lang
      : (isLangCode(dbLang) ? dbLang : 'en')) as LangCode;

    // Keep DB language in sync if the phone passed a newer selected language.
    if (req.query.lang && isLangCode(req.query.lang) && req.query.lang !== dbLang) {
      void db().from('profiles').update({ lang: viewerLang }).eq('id', req.user!.id);
      if (role === 'asha' && ashaRow?.id) void db().from('ashas').update({ lang: viewerLang }).eq('id', ashaRow.id);
      else if (role === 'mother') void db().from('mothers').update({ lang: viewerLang }).eq('id', m.id);
    }

    const msgs = ok(await db().from('chat_messages').select('id, sender_role, orig_lang, orig_text, translations, urgent, read_at, created_at')
      .eq('mother_id', m.id).order('created_at', { ascending: false }).limit(50)) as {
      id: string; sender_role: string; orig_lang: string; orig_text: string;
      translations: Record<string, string>; urgent: boolean; read_at: string | null; created_at: string;
    }[];

    const unread = msgs.filter((x) => x.sender_role !== role && x.sender_role !== 'system' && !x.read_at).map((x) => x.id);
    if (unread.length) await db().from('chat_messages').update({ read_at: new Date().toISOString() }).in('id', unread);

    // Backfill translations for any messages missing (or poisoned with untranslated text for) the viewer's current language.
    const missing = msgs.filter((x) => {
      if (!x.orig_text) return false;
      const src = isLangCode(x.orig_lang) ? x.orig_lang : detectScriptLang(x.orig_text, 'en');
      return needsRetranslation(x.orig_text, src, viewerLang, x.translations?.[viewerLang]);
    });
    if (missing.length) {
      await Promise.all(missing.map(async (x) => {
        const src = isLangCode(x.orig_lang) ? x.orig_lang : detectScriptLang(x.orig_text, 'en');
        try {
          const translated = await voice.translate(x.orig_text, src, viewerLang);
          if (translated) {
            const nextTranslations = { ...(x.translations ?? {}), [viewerLang]: translated };
            x.translations = nextTranslations;
            await db().from('chat_messages').update({ translations: nextTranslations }).eq('id', x.id);
          }
        } catch (err) {
          req.log.warn({ err: String(err).slice(0, 200), msgId: x.id, from: src, to: viewerLang }, 'chat backfill translate failed');
        }
      }));
    }

    const localizedMotherName = role === 'asha' ? await trForViewer(m.name, m.lang, viewerLang) : m.name;
    const localizedAshaName = role === 'mother' ? await trForViewer(ashaRow?.name ?? null, ashaRow?.lang ?? 'en', viewerLang) : (ashaRow?.name ?? null);

    return {
      motherId: m.id,
      motherName: localizedMotherName,
      motherLang: m.lang,
      ashaName: localizedAshaName,
      lang: viewerLang,
      messages: msgs.reverse(),
    };
  });

  r.post('/chat/send', {
    preHandler: authenticate, config: limit(30),
    schema: { body: z.object({ motherId: uuid.optional(), text: z.string().trim().min(1).max(1000), lang: z.string(), urgent: z.boolean().optional() }) },
  }, async (req) => {
    const { m, role } = await thread(req, req.body.motherId);
    const ashaRow = (m as unknown as { ashas: { id: string; name: string; lang: string; user_id: string | null } | null }).ashas;
    const from = (isLangCode(req.body.lang) ? req.body.lang : 'en') as LangCode;
    const senderDbLang = role === 'mother' ? m.lang : (ashaRow?.lang ?? 'en');
    if (from !== senderDbLang) {
      void db().from('profiles').update({ lang: from }).eq('id', req.user!.id);
      if (role === 'asha' && ashaRow?.id) void db().from('ashas').update({ lang: from }).eq('id', ashaRow.id);
      else if (role === 'mother') void db().from('mothers').update({ lang: from }).eq('id', m.id);
    }

    const rawTo = role === 'mother' ? (ashaRow?.lang ?? 'hi') : m.lang;
    const to = (isLangCode(rawTo) ? rawTo : 'en') as LangCode;
    // A mother's message is checked for danger signs first, on fixed rules (never the LLM).
    const safety = role === 'mother' ? checkSafety(req.body.text, from) : null;
    // Parity with /ask: a danger sign, an SOS (labour) or self-harm all make it urgent and raise an alert.
    const critical = safety?.kind === 'danger' || safety?.kind === 'sos' || safety?.kind === 'selfHarm';
    let translated: string | null = null;
    if (to !== from) {
      try {
        translated = await voice.translate(req.body.text, from, to);
      } catch (err) {
        req.log.warn({ err: String(err).slice(0, 200), from, to }, 'chat translate failed, will retry on backfill');
        translated = null;
      }
    }
    const urgent = !!req.body.urgent || !!critical;
    // Store both languages only when translation succeeded, so failed translations are never cached as poisoned entries.
    const translations: Record<string, string> =
      to === from
        ? { [from]: req.body.text }
        : translated
          ? { [from]: req.body.text, [to]: translated }
          : { [from]: req.body.text };
    const row = ok(await db().from('chat_messages').insert({
      mother_id: m.id, sender_id: req.user!.id, sender_role: role, orig_lang: from, orig_text: req.body.text,
      translations, urgent,
    }).select('id, sender_role, orig_lang, orig_text, translations, urgent, read_at, created_at').single());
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
    return { id: row.id, created_at: row.created_at, message: row, danger: safety?.kind === 'danger' ? safety.category : null };
  });

  // ── Ask Janani ────────────────────────────────────────────────────────────
  const AskTurnSchema = z.object({
    role: z.enum(['mother', 'janani']),
    text: z.string().trim().min(1).max(1500),
  });

  r.post(
    '/ask',
    {
      preHandler: authenticate,
      config: limit(20),
      schema: {
        body: z.object({
          text: z.string().trim().min(1).max(500),
          lang: z.string(),
          history: z.array(AskTurnSchema).max(20).optional(),
          handoffAlreadySent: z.boolean().optional(),
        }),
      },
    },
    async (req) => {
      const u = req.user!;
      if (u.role !== 'mother' || !u.motherId) throw forbidden('wrong_role', 'mothers ask');
      const lang = (isLangCode(req.body.lang) ? req.body.lang : 'en') as LangCode;
      const history: SchemeChatTurn[] = req.body.history ?? [];

      const m = ok(
        await db()
          .from('mothers')
          .select('id, name, state, lang, status, asha_id, edd, edd_verified, rch_number, gravida, live_children, age, facts, ashas!asha_id(id, name, lang, user_id)')
          .eq('id', u.motherId)
          .single(),
      ) as {
        id: string;
        name: string | null;
        state: string | null;
        lang: string | null;
        status: string | null;
        asha_id: string | null;
        edd: string | null;
        edd_verified: boolean | null;
        rch_number: string | null;
        gravida: number | null;
        live_children: number | null;
        age: number | null;
        facts: Record<string, unknown> | null;
        ashas: { id: string; name: string; lang: string | null; user_id: string | null } | null;
      };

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

      const en = lang === 'en' ? req.body.text : await voice.translate(req.body.text, lang, 'en').catch(() => req.body.text);
      const next = ok(await db().from('checkups').select('kind, due_date').eq('mother_id', m.id).is('done_at', null).order('due_date').limit(1)) as { kind: string; due_date: string }[];
      const month = m.edd ? gestation(m.edd, todayIso()).month : null;
      const ctx = { faqs: FAQS, month, nextCheckup: next[0] ? `${next[0].kind} on ${next[0].due_date}` : null, history };

      // Route first (with recent conversation context so short follow-ups stay on topic).
      const routed = app.deps.claude
        ? await app.deps.claude.ask(en, ctx).catch((e) => { req.log.warn({ err: String(e).slice(0, 200) }, 'claude failed, keyword fallback'); return keywordAsk(en); })
        : keywordAsk(en);

      const isScheme = routed.category === 'scheme';

      if (isScheme) {
        const hospitalRow = ok(
          await db().from('birth_plan').select('value').eq('mother_id', m.id).eq('item', 'hospital').maybeSingle(),
        ) as { value: string | null } | null;
        const rawHospital = hospitalRow?.value ?? null;
        const nearbyHospital = resolveLocalizedVisitValue(m.facts, 'nearbyHospital', lang, rawHospital);

        const effectiveState = (m.state ?? LANG_DEFAULT_STATE[lang]) as StateCode | undefined;
        const facts: KnownFacts = { ...(m.facts as KnownFacts | undefined) };
        if (effectiveState) facts.state = effectiveState;
        if (m.age != null) facts.age = m.age;
        if (m.gravida != null) facts.gravida = m.gravida;
        if (m.live_children != null) facts.liveChildren = m.live_children;

        const eligible = moneyYouCanGet(SCHEMES, facts).map((e): SchemeChatEligibility => ({
          id: e.scheme.id,
          name: e.scheme.name.en ?? e.scheme.id,
          status: e.status as 'eligible' | 'maybe',
          amount: e.scheme.amount,
          benefit: e.scheme.benefit,
          documents: [...e.scheme.documents],
        }));

        const verified = m.status === 'verified' || !!m.edd_verified;
        const profile: SchemeChatProfile = {
          name: m.name,
          state: effectiveState ?? null,
          verified,
          rchNumber: verified ? (m.rch_number ?? null) : null,
          gravida: m.gravida,
          liveChildren: m.live_children,
          month,
          ashaName: m.ashas?.name ?? null,
          nearbyHospital,
        };

        const scriptDoc = loadGovernmentSchemesScript();
        const schemeRes: SchemeChatResult = app.deps.claude
          ? await app.deps.claude
              .answerScheme({ lang, question: req.body.text, history, scriptDoc, profile, schemes: eligible })
              .catch((e) => {
                req.log.warn({ err: String(e).slice(0, 200) }, 'claude answerScheme failed, deterministic fallback');
                return buildSchemeFallbackReply(eligible, lang);
              })
          : buildSchemeFallbackReply(eligible, lang);

        if (schemeRes.escalate) {
          await alert(m.id, m.asha_id, 'question', 'warn', { category: 'symptom', text: en.slice(0, 300) });
        }

        let handoffSent = false;
        if (schemeRes.handoffToAsha && !req.body.handoffAlreadySent && m.asha_id) {
          const summaryEn =
            schemeRes.ashaSummary ??
            `${m.name ?? 'Mother'}: Asked about maternity schemes. Help check documents: Aadhaar, linked bank account, MCP card.`;
          const ashaLang: LangCode = m.ashas?.lang && isLangCode(m.ashas.lang) ? m.ashas.lang : 'en';
          const translations: Record<string, string> = { en: summaryEn };
          const targetLangs = [...new Set<LangCode>([lang, ashaLang].filter((l) => l !== 'en'))];
          await Promise.all(
            targetLangs.map(async (target) => {
              try {
                const tr = await voice.translate(summaryEn, 'en', target);
                if (tr) translations[target] = tr;
              } catch (err) {
                req.log.warn({ err: String(err).slice(0, 200), to: target }, 'scheme handoff translate failed');
              }
            }),
          );
          ok(
            await db().from('chat_messages').insert({
              mother_id: m.id,
              sender_id: u.id,
              sender_role: 'mother',
              orig_lang: 'en',
              orig_text: summaryEn,
              translations,
              urgent: false,
            }),
          );
          const toks = await tokens([m.ashas?.user_id]);
          if (toks.length) {
            void push.send({
              to: toks,
              title: 'Janani',
              body: `${m.name ?? 'A mother'} asked for help with maternity schemes`,
              data: { kind: 'chat', motherId: m.id },
            });
          }
          await events.record({ kind: 'ask.scheme_handoff', channel: 'app', actorId: u.id, motherId: m.id, detail: { summary: summaryEn.slice(0, 300) } });
          handoffSent = true;
        }

        await events.record({
          kind: 'ask.asked',
          channel: 'app',
          actorId: u.id,
          motherId: m.id,
          detail: { q: en.slice(0, 300), category: 'scheme', faq: null, handoffSent },
        });
        return {
          danger: null,
          faq: null,
          escalate: !!schemeRes.escalate,
          category: 'scheme' as const,
          reply: schemeRes.reply,
          handoffSent,
          closing: !!schemeRes.closing,
        };
      }

      if (routed.escalate) await alert(m.id, m.asha_id, 'question', 'warn', { category: routed.category, text: en.slice(0, 300) });
      if (routed.category === 'tell_asha' && routed.message) {
        await db().from('chat_messages').insert({ mother_id: m.id, sender_id: u.id, sender_role: 'mother', orig_lang: 'en', orig_text: routed.message, translations: {} });
      }

      // When not asking about policies/schemes (and not a matched FAQ / symptom / medicine / tell_asha),
      // let Claude give a warm, safe generic reply in the mother's language.
      if ((routed.category === 'unknown' || routed.category === 'schedule') && !routed.escalate && !routed.faq && app.deps.claude) {
        const genRes = await app.deps.claude
          .answerGeneral({
            lang,
            question: req.body.text,
            history,
            profile: { name: m.name, month, nextCheckup: ctx.nextCheckup, ashaName: m.ashas?.name ?? null },
          })
          .catch((e) => {
            req.log.warn({ err: String(e).slice(0, 200) }, 'claude answerGeneral failed, falling back to generic line');
            return null;
          });
        if (genRes?.reply) {
          if (genRes.escalate) await alert(m.id, m.asha_id, 'question', 'warn', { category: 'symptom', text: en.slice(0, 300) });
          await events.record({ kind: 'ask.asked', channel: 'app', actorId: u.id, motherId: m.id, detail: { q: en.slice(0, 300), category: routed.category, faq: null } });
          return {
            danger: null,
            faq: null,
            escalate: !!genRes.escalate,
            category: routed.category,
            reply: genRes.reply,
            closing: !!genRes.closing,
          };
        }
      }

      // Kept so her ASHA sees what she asked (mother detail), never the audio.
      await events.record({ kind: 'ask.asked', channel: 'app', actorId: u.id, motherId: m.id, detail: { q: en.slice(0, 300), category: routed.category, faq: routed.faq } });
      return { danger: null, ...routed };
    },
  );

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
