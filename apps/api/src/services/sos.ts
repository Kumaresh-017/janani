import {
  clipName,
  resolveLine,
  signText,
  sosAshaSms,
  sosContactSms,
  sosOkSms,
  sosTicks,
  type ChannelState,
  type LangCode,
  type SosCategory,
  type SosChannels,
  type SosOutcome,
  type SosStatus,
  type SosTarget,
  type SosView,
} from '@janani/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../env.js';
import { makeLocToken } from '../lib/locToken.js';
import type { EventLog } from './eventLog.js';
import type { Push } from './push.js';
import { callTwiml, type CallResult, type Calls, type Sms, type SmsResult } from './twilio.js';

/** sos_events as the API reads it. */
export type SosRow = {
  id: string;
  mother_id: string;
  category: SosCategory;
  status: SosStatus;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  token_expires_at: string | null;
  channels: SosChannels;
  escalation_step: number;
  next_escalation_at: string | null;
  acked_at: string | null;
  acked_by: string | null;
  outcome: SosOutcome | null;
  resolved_at: string | null;
  started_offline: boolean;
  created_at: string;
};

/** Everyone an SOS can reach, loaded once per SOS. */
export type SosContext = {
  mother: { id: string; userId: string | null; name: string; phone?: string | null; lang: LangCode; state: string | null; village: string | null; lat: number | null; lng: number | null };
  asha: { id: string; name: string; phone: string; lang: LangCode; userId: string | null } | null;
  contacts: { name: string; phone: string; priority: number }[];
  phc: { name: string; phone: string | null } | null;
};

export type Ping = { lat: number; lng: number; accuracy: number | null; at: string };

export interface SosStore {
  context(motherId: string): Promise<SosContext | null>;
  get(id: string): Promise<SosRow | null>;
  /** Her latest SOS that is not resolved, if any. */
  open(motherId: string): Promise<SosRow | null>;
  /** Insert; if the id exists already (a replayed outbox entry) return that row with created=false. */
  insert(row: Omit<SosRow, 'acked_at' | 'acked_by' | 'outcome' | 'resolved_at' | 'created_at'> & { created_at?: string }): Promise<{ row: SosRow; created: boolean }>;
  /**
   * Update; with `ifStep`, only when escalation_step still equals it (claims one escalation);
   * with `onlyActive`, only while status is still 'active' (so a resolve can't be undone).
   */
  update(id: string, patch: Partial<SosRow>, ifStep?: number, onlyActive?: boolean): Promise<SosRow | null>;
  /** Merge channel entries into sos_events.channels (atomic jsonb merge in the database). */
  addChannels(id: string, add: SosChannels): Promise<void>;
  addPing(id: string, p: Omit<Ping, 'at'>): Promise<void>;
  latestPing(id: string): Promise<Ping | null>;
  pushTokens(userId: string): Promise<string[]>;
  addAlert(a: { motherId: string; ashaId: string | null; sosId: string; category: SosCategory }): Promise<void>;
  ackAlert(sosId: string, by: string): Promise<void>;
  resolveAlerts(sosId: string): Promise<void>;
  /** Active SOS whose escalation time has come. */
  due(now: Date): Promise<SosRow[]>;
  /** Public URL of a pre-made phone clip (call-audio/twilio/<lang>/<clip>.mp3), if uploaded. */
  callClip(lang: LangCode, lineId: string): Promise<string | null>;
}

export type SosDeps = {
  store: SosStore;
  sms: Sms;
  calls: Calls;
  push: Push;
  events: EventLog;
  log: FastifyBaseLogger;
  config: Pick<Config, 'PUBLIC_API_BASE_URL' | 'LOC_TOKEN_SECRET' | 'LOC_TOKEN_TTL_MIN' | 'SOS_ESCALATION_SECONDS' | 'DEMO_MODE' | 'DEMO_EMERGENCY_NUMBER'>;
  now?: () => Date;
};

export type StartInput = {
  id: string;
  category: SosCategory;
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  /** She was offline: the phone already sent SIM SMS and this is the outbox replay. */
  startedOffline?: boolean;
  simSmsSent?: number;
  startedAt?: string;
};

const iso = (d: Date) => d.toISOString();
/** The escalation ladder after the first fan-out (docs/user-flows.md §3). */
export const LAST_STEP = 3;

export function makeSos(d: SosDeps) {
  const now = () => (d.now ? d.now() : new Date());
  const { store, events, log, config } = d;
  const httpsBase = config.PUBLIC_API_BASE_URL.startsWith('https://') ? config.PUBLIC_API_BASE_URL.replace(/\/$/, '') : null;

  function link(row: SosRow, lang: LangCode): string {
    const exp = row.token_expires_at ? new Date(row.token_expires_at) : new Date(now().getTime() + config.LOC_TOKEN_TTL_MIN * 60_000);
    const base = config.PUBLIC_API_BASE_URL.replace(/\/$/, '');
    if (!config.LOC_TOKEN_SECRET) return `${base}/loc/unavailable`;
    return `${base}/loc/${makeLocToken(config.LOC_TOKEN_SECRET, row.id, exp)}?l=${lang}`;
  }

  const ch = (status: string, to: SosTarget, extra: Partial<ChannelState> = {}): ChannelState => ({ status, at: iso(now()), to, ...extra });
  const smsCh = (r: SmsResult, to: SosTarget, name?: string): ChannelState =>
    ch(r.status, to, { ...(name ? { name } : {}), ...(r.status === 'sent' ? { sid: r.sid } : {}) });
  const callCh = (r: CallResult, to: SosTarget, name?: string, step?: number): ChannelState =>
    ch(r.status, to, { ...(name ? { name } : {}), ...(r.status === 'queued' ? { sid: r.sid } : {}), ...(step ? { step } : {}) });

  async function record(row: SosRow, key: string, c: ChannelState, actorId: string | null = null) {
    const [kindBase, channel] = key.startsWith('push') ? ['push', 'push' as const] : key.startsWith('call') ? ['call', 'call' as const] : ['sms', 'sms' as const];
    const kind = c.status === 'skipped_unverified' ? 'twilio.skipped_unverified'
      : ['sent', 'queued'].includes(c.status) ? `${kindBase}.sent` : `${kindBase}.${c.status}`;
    await events.record({ kind, channel, status: c.status, actorId, motherId: row.mother_id, sosId: row.id, detail: { key, to: c.to, name: c.name, step: c.step } });
  }

  async function call(row: SosRow, to: string, lineId: string, lang: LangCode, params: Record<string, string>, key: string): Promise<CallResult> {
    const text = resolveLine(lineId, lang, params)?.text ?? resolveLine('call.sos.generic', lang)!.text;
    // A pre-made clip only exists for static lines; live lines use Twilio's voice with her details.
    const clipUrl = lineId === 'call.sos.generic' ? await store.callClip(lang, lineId).catch(() => null) : null;
    const status = httpsBase ? `${httpsBase}/twilio/status?sos=${row.id}&key=${encodeURIComponent(key)}` : undefined;
    return d.calls.call(to, callTwiml({ clipUrl, text, lang }), status);
  }

  /** Push, SMS and a call to her ASHA; SMS to her family. In parallel; one write at the end. */
  async function fanOut(row: SosRow, ctx: SosContext): Promise<SosChannels> {
    const { mother, asha } = ctx;
    const out: SosChannels = {};
    const jobs: Promise<void>[] = [];
    if (asha) {
      const sign = signText(row.category, asha.lang);
      jobs.push((async () => {
        const tokens = asha.userId ? await store.pushTokens(asha.userId) : [];
        const r = await d.push.send({
          to: tokens, channelId: 'sos',
          title: `🆘 ${mother.name} – ${sign}`,
          body: resolveLine('call.sos.asha', asha.lang, { name: mother.name, sign })?.text ?? 'SOS',
          data: { kind: 'sos', sosId: row.id, motherId: mother.id },
        });
        out['push.asha'] = ch(r.status, 'asha', { name: asha.name });
      })());
      jobs.push((async () => { out['sms.asha'] = smsCh(await d.sms.send(asha.phone, sosAshaSms(asha.lang, mother.name, sign, link(row, asha.lang))), 'asha', asha.name); })());
      jobs.push((async () => { out['call.asha'] = callCh(await call(row, asha.phone, 'call.sos.asha', asha.lang, { name: mother.name, sign }, 'call.asha'), 'asha', asha.name); })());
    } else {
      out['sms.asha'] = ch('no_number', 'asha');
    }
    const sign = signText(row.category, mother.lang);
    ctx.contacts.slice(0, 3).forEach((c, i) => {
      jobs.push((async () => {
        out[`sms.contact.${i + 1}`] = smsCh(await d.sms.send(c.phone, sosContactSms(mother.lang, mother.name, sign, link(row, mother.lang))), 'contact', c.name);
      })());
    });
    await Promise.allSettled(jobs);
    await store.addChannels(row.id, out).catch((err) => log.error({ err, sosId: row.id }, 'sos channels write failed'));
    for (const [k, c] of Object.entries(out)) await record(row, k, c);
    return out;
  }

  async function view(row: SosRow, ctx?: SosContext | null): Promise<SosView> {
    const c = ctx === undefined ? await store.context(row.mother_id) : ctx;
    return {
      id: row.id,
      status: row.status,
      category: row.category,
      createdAt: row.created_at,
      ackedAt: row.acked_at,
      resolvedAt: row.resolved_at,
      outcome: row.outcome,
      asha: c?.asha ? { name: c.asha.name, phone: c.asha.phone } : null,
      channels: row.channels ?? {},
      ticks: sosTicks(row.channels ?? {}, row.status),
    };
  }

  return {
    view,
    link,

    /**
     * Start (or replay) an SOS. Idempotent on the id the phone generated. Returns the row at once
     * and the fan-out as a promise: the route waits for it briefly, then answers anyway.
     */
    async start(motherId: string, actorId: string, input: StartInput): Promise<{ row: SosRow; ctx: SosContext; created: boolean; fanOut: Promise<SosChannels> }> {
      const ctx = await store.context(motherId);
      if (!ctx) throw new Error('mother not found');
      const t = now();
      const simChannels: SosChannels = input.simSmsSent ? { sim_sms: ch('sent', 'mother', { name: String(input.simSmsSent) }) } : {};
      const { row, created } = await store.insert({
        id: input.id,
        mother_id: motherId,
        category: input.category,
        status: 'active',
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        accuracy_m: input.accuracy ?? null,
        token_expires_at: iso(new Date(t.getTime() + config.LOC_TOKEN_TTL_MIN * 60_000)),
        channels: simChannels,
        escalation_step: 0,
        next_escalation_at: iso(new Date(t.getTime() + config.SOS_ESCALATION_SECONDS * 1000)),
        started_offline: !!input.startedOffline,
        ...(input.startedAt ? { created_at: input.startedAt } : {}),
      });
      if (row.mother_id !== motherId) throw Object.assign(new Error('sos id belongs to someone else'), { code: 'conflict' });
      if (!created) return { row, ctx, created, fanOut: Promise.resolve(row.channels) };

      await events.record({
        kind: 'sos.started', channel: input.startedOffline ? 'sim_sms' : 'app', status: 'active', actorId, motherId, sosId: row.id,
        detail: { category: row.category, hasLocation: row.lat != null, accuracy: row.accuracy_m, startedOffline: !!input.startedOffline, simSms: input.simSmsSent ?? 0 },
      });
      await store.addAlert({ motherId, ashaId: ctx.asha?.id ?? null, sosId: row.id, category: row.category })
        .catch((err) => log.error({ err, sosId: row.id }, 'sos alert insert failed'));
      const fan = fanOut(row, ctx).catch((err) => { log.error({ err, sosId: row.id }, 'sos fan-out failed'); return {} as SosChannels; });
      return { row, ctx, created, fanOut: fan };
    },

    async ping(row: SosRow, p: Omit<Ping, 'at'>) {
      await store.addPing(row.id, p);
      await store.update(row.id, { lat: p.lat, lng: p.lng, accuracy_m: p.accuracy });
    },

    /** Her ASHA says "I'm going". Stops the escalation ladder. */
    async ack(row: SosRow, actorId: string): Promise<SosRow> {
      if (row.status !== 'active') return row;
      const next = (await store.update(row.id, { status: 'acked', acked_at: iso(now()), acked_by: actorId, next_escalation_at: null }, undefined, true)) ?? row;
      await store.ackAlert(row.id, actorId).catch((err) => log.warn({ err }, 'alert ack failed'));
      await events.record({ kind: 'sos.acked', channel: 'app', status: 'acked', actorId, motherId: row.mother_id, sosId: row.id });
      return next;
    },

    /**
     * Close it. A mistake tells everyone who got an SMS that she is fine (no blame).
     * The live-location link stops working at once.
     */
    async resolve(row: SosRow, actorId: string, outcome: SosOutcome, by: 'mother' | 'asha'): Promise<SosRow> {
      if (row.status === 'resolved') return row;
      const t = iso(now());
      const next = (await store.update(row.id, { status: 'resolved', outcome, resolved_at: t, token_expires_at: t, next_escalation_at: null })) ?? row;
      await store.resolveAlerts(row.id).catch((err) => log.warn({ err }, 'alert resolve failed'));
      await events.record({ kind: 'sos.resolved', channel: 'app', status: outcome, actorId, motherId: row.mother_id, sosId: row.id, detail: { by } });
      if (outcome === 'false_alarm') {
        const ctx = await store.context(row.mother_id);
        if (ctx) {
          const told = Object.entries(row.channels ?? {}).filter(([k, c]) => k.startsWith('sms.') && c.status === 'sent');
          const out: SosChannels = {};
          for (const [k, c] of told) {
            const to = c.to === 'asha' ? ctx.asha : ctx.contacts[Number(k.split('.').pop()) - 1];
            if (!to) continue;
            const lang = c.to === 'asha' && ctx.asha ? ctx.asha.lang : ctx.mother.lang;
            out[`ok.${k}`] = smsCh(await d.sms.send(to.phone, sosOkSms(lang, ctx.mother.name)), c.to, c.name);
          }
          if (Object.keys(out).length) {
            await store.addChannels(row.id, out);
            for (const [k, c] of Object.entries(out)) await record(next, k, c, actorId);
          }
        }
      }
      return next;
    },

    /**
     * Called by the every-minute sweep. Nobody acknowledged in time: call the ASHA again,
     * then her first family contact, then the PHC. Each step is claimed with a conditional
     * update, so two sweeps never run the same step twice.
     */
    async escalate(): Promise<number> {
      let n = 0;
      for (const row of await store.due(now())) {
        const step = row.escalation_step + 1;
        if (step > LAST_STEP) { await store.update(row.id, { next_escalation_at: null }, row.escalation_step, true); continue; }
        const nextAt = step < LAST_STEP ? iso(new Date(now().getTime() + config.SOS_ESCALATION_SECONDS * 1000)) : null;
        // Claim this step: only if escalation_step is unchanged AND it is still active (not acked/resolved).
        const claimed = await store.update(row.id, { escalation_step: step, next_escalation_at: nextAt }, row.escalation_step, true);
        if (!claimed) continue;
        n++;
        const ctx = await store.context(row.mother_id);
        if (!ctx) continue;
        try {
        const sign = (lang: LangCode) => signText(row.category, lang);
        const out: SosChannels = {};
        if (step === 1 && ctx.asha) {
          out['call.asha.2'] = callCh(await call(row, ctx.asha.phone, 'call.sos.asha', ctx.asha.lang, { name: ctx.mother.name, sign: sign(ctx.asha.lang) }, 'call.asha.2'), 'asha', ctx.asha.name, step);
        } else if (step === 2 && ctx.contacts[0]) {
          const c = ctx.contacts[0];
          out['call.contact.1'] = callCh(await call(row, c.phone, 'call.sos.family', ctx.mother.lang, { name: ctx.mother.name, sign: sign(ctx.mother.lang) }, 'call.contact.1'), 'contact', c.name, step);
        } else if (step === 3) {
          // Demo safety: the PHC number is replaced by the demo phone, like 108 on the app.
          const phone = config.DEMO_MODE ? config.DEMO_EMERGENCY_NUMBER : ctx.phc?.phone;
          if (!phone) out['call.phc'] = ch('no_number', 'phc', { step });
          else {
            const lang: LangCode = ctx.asha?.lang ?? ctx.mother.lang;
            out['sms.phc'] = smsCh(await d.sms.send(phone, sosAshaSms(lang, ctx.mother.name, sign(lang), link(row, lang))), 'phc', ctx.phc?.name);
            out['call.phc'] = callCh(await call(row, phone, 'call.sos.phc', lang, { name: ctx.mother.name, village: ctx.mother.village ?? '', sign: sign(lang) }, 'call.phc'), 'phc', ctx.phc?.name, step);
          }
        } else {
          out[`skip.${step}`] = ch('no_number', step === 1 ? 'asha' : 'contact', { step });
        }
        await store.addChannels(row.id, out);
        await events.record({ kind: 'sos.escalated', channel: 'cron', status: String(step), motherId: row.mother_id, sosId: row.id, detail: { step } });
        for (const [k, c] of Object.entries(out)) if (!k.startsWith('skip')) await record(row, k, c);
        } catch (err) {
          // One mother's failed escalation must not stop the others; the step is already claimed.
          log.error({ err, sosId: row.id, step }, 'sos escalation row failed');
        }
      }
      return n;
    },
  };
}

export type SosEngine = ReturnType<typeof makeSos>;

// ── Supabase ────────────────────────────────────────────────────────────────

const SOS_COLS = 'id, mother_id, category, status, lat, lng, accuracy_m, token_expires_at, channels, escalation_step, next_escalation_at, acked_at, acked_by, outcome, resolved_at, started_offline, created_at';

function must<T>(r: { data: T | null; error: { message: string; code?: string } | null }, what: string): T | null {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
}

export function supabaseSosStore(db: SupabaseClient, supabaseUrl: string): SosStore {
  let clips: { at: number; byLang: Map<string, Set<string>> } | null = null;
  return {
    async context(motherId) {
      const m = must(await db.from('mothers').select('id, user_id, name, phone, lang, state, village, lat, lng, asha_id').eq('id', motherId).maybeSingle(), 'mother') as
        { id: string; user_id: string | null; name: string | null; phone: string | null; lang: string; state: string | null; village: string | null; lat: number | null; lng: number | null; asha_id: string | null } | null;
      if (!m) return null;
      const [asha, contacts] = await Promise.all([
        m.asha_id ? db.from('ashas').select('id, name, phone, lang, user_id, phc_id').eq('id', m.asha_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
        db.from('emergency_contacts').select('name, phone, priority').eq('mother_id', motherId).order('priority'),
      ]);
      const a = must(asha, 'asha') as { id: string; name: string; phone: string; lang: string; user_id: string | null; phc_id: string | null } | null;
      let phc: SosContext['phc'] = null;
      if (a?.phc_id) {
        const f = must(await db.from('facilities').select('name, phone').eq('id', a.phc_id).maybeSingle(), 'phc') as { name: string; phone: string | null } | null;
        if (f) phc = f;
      }
      return {
        mother: { id: m.id, userId: m.user_id, name: m.name ?? '', phone: m.phone ?? null, lang: m.lang as LangCode, state: m.state, village: m.village, lat: m.lat, lng: m.lng },
        asha: a ? { id: a.id, name: a.name, phone: a.phone, lang: a.lang as LangCode, userId: a.user_id } : null,
        contacts: (must(contacts, 'contacts') ?? []) as SosContext['contacts'],
        phc,
      };
    },
    async get(id) {
      return must(await db.from('sos_events').select(SOS_COLS).eq('id', id).maybeSingle(), 'sos') as SosRow | null;
    },
    async open(motherId) {
      return must(await db.from('sos_events').select(SOS_COLS).eq('mother_id', motherId).neq('status', 'resolved')
        .order('created_at', { ascending: false }).limit(1).maybeSingle(), 'open sos') as SosRow | null;
    },
    async insert(row) {
      const ins = await db.from('sos_events').insert(row).select(SOS_COLS).single();
      if (!ins.error) return { row: ins.data as SosRow, created: true };
      if (ins.error.code !== '23505') throw new Error(`sos insert: ${ins.error.message}`);
      const existing = must(await db.from('sos_events').select(SOS_COLS).eq('id', row.id).single(), 'sos replay') as SosRow;
      return { row: existing, created: false };
    },
    async update(id, patch, ifStep, onlyActive) {
      let q = db.from('sos_events').update(patch).eq('id', id);
      if (ifStep !== undefined) q = q.eq('escalation_step', ifStep);
      if (onlyActive) q = q.eq('status', 'active');
      return must(await q.select(SOS_COLS).maybeSingle(), 'sos update') as SosRow | null;
    },
    async addChannels(id, add) {
      if (!Object.keys(add).length) return;
      // Atomic jsonb merge in the database (supabase/migrations/…_sos_channels_merge.sql):
      // the fan-out, the sweep and Twilio callbacks write concurrently, so a JS read-modify-write
      // would lose entries.
      const { error } = await db.rpc('sos_merge_channels', { p_id: id, p_add: add });
      if (error) throw new Error(`channels write: ${error.message}`);
    },
    async addPing(id, p) {
      must(await db.from('location_pings').insert({ sos_id: id, lat: p.lat, lng: p.lng, accuracy_m: p.accuracy }), 'ping');
    },
    async latestPing(id) {
      const r = must(await db.from('location_pings').select('lat, lng, accuracy_m, at').eq('sos_id', id).order('at', { ascending: false }).limit(1).maybeSingle(), 'ping') as
        { lat: number; lng: number; accuracy_m: number | null; at: string } | null;
      return r ? { lat: r.lat, lng: r.lng, accuracy: r.accuracy_m, at: r.at } : null;
    },
    async pushTokens(userId) {
      const rows = (must(await db.from('devices').select('expo_push_token').eq('user_id', userId), 'devices') ?? []) as { expo_push_token: string }[];
      return rows.map((r) => r.expo_push_token);
    },
    async addAlert(a) {
      must(await db.from('alerts').insert({ mother_id: a.motherId, asha_id: a.ashaId, type: 'sos', severity: 'urgent', payload: { sosId: a.sosId, category: a.category } }), 'alert');
    },
    async ackAlert(sosId, by) {
      must(await db.from('alerts').update({ ack_at: new Date().toISOString(), ack_by: by }).eq('type', 'sos').eq('payload->>sosId', sosId).is('ack_at', null), 'alert ack');
    },
    async resolveAlerts(sosId) {
      must(await db.from('alerts').update({ resolved_at: new Date().toISOString() }).eq('type', 'sos').eq('payload->>sosId', sosId).is('resolved_at', null), 'alert resolve');
    },
    async due(now) {
      return (must(await db.from('sos_events').select(SOS_COLS).eq('status', 'active').lte('next_escalation_at', now.toISOString()).limit(20), 'due') ?? []) as SosRow[];
    },
    async callClip(lang, lineId) {
      if (!clips || Date.now() - clips.at > 10 * 60_000) clips = { at: Date.now(), byLang: new Map() };
      let set = clips.byLang.get(lang);
      if (!set) {
        const { data } = await db.storage.from('call-audio').list(`twilio/${lang}`, { limit: 1000 });
        set = new Set((data ?? []).map((f) => f.name));
        clips.byLang.set(lang, set);
      }
      const name = `${clipName(lineId)}.mp3`;
      return set.has(name) ? `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/call-audio/twilio/${lang}/${name}` : null;
    },
  };
}
