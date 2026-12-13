import {
  scrubUrl,
  type AshaVisitExtracted, type AshaVisitFieldKey, type HomeBundle, type LangCode, type OnbStep, type PaperKind, type PlanItem, type RchType, type SosCategory, type SosView,
} from '@janani/shared';
import { File } from 'expo-file-system';

import { env } from '@/lib/env';
import { logger } from '@/lib/log';

/**
 * Client for the Janani API. The session (lib/session.tsx) registers a token provider;
 * before login, calls go without a token and protected routes answer 401.
 */
let tokenProvider: () => Promise<string | null> = async () => null;
export function setAuthTokenProvider(fn: () => Promise<string | null>): void {
  tokenProvider = fn;
}

export type Relation = 'husband' | 'mother' | 'motherInLaw' | 'other';

/** GET /me: who she is and where she is in registration (apps/api/src/routes/onboarding.ts). */
export type Me = {
  role: 'mother' | 'asha';
  lang: string;
  phone: string | null;
  mother: null | {
    id: string; name: string | null; village: string | null; state: string | null;
    month: number | null; approx: boolean; sharedPhone: boolean; status: string; onboarded: boolean;
  };
  asha: null | { id: string; name: string; photoUrl: string | null };
  onboarding: null | {
    door: 'A' | 'B'; consented: boolean; next: OnbStep; remaining: number;
    contacts: { name: string; relation: string | null; phone: string }[];
  };
};

export type OnbAnswer =
  | { step: 'doorA'; confirmed: boolean }
  | { step: 'name'; name: string }
  | { step: 'months'; months: number | 'unknown' }
  | { step: 'lmpMonth'; month: number | 'unknown' }
  | { step: 'lmpPart'; part: 'early' | 'middle' | 'late' }
  | { step: 'moving' | 'belly' | 'first'; value: boolean | null }
  | { step: 'place'; village: string; district?: string | null; state?: string | null; lat?: number | null; lng?: number | null }
  | { step: 'landmark' | 'contact'; skipped: true }
  | { step: 'asha'; ashaId: string }
  | { step: 'card'; value: 'no' | 'unsure' }
  | { step: 'shared'; value: boolean };

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`${status} ${code}`);
  }
}

async function request<T>(path: string, init: RequestInit & { timeoutMs?: number }): Promise<T> {
  if (!env.apiBaseUrl) throw new ApiError(0, 'not_configured');
  const token = await tokenProvider();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 8000);
  const started = Date.now();
  try {
    const res = await fetch(`${env.apiBaseUrl.replace(/\/$/, '')}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { ...(init.headers as Record<string, string>), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
    const body = (await res.json().catch(() => ({}))) as T & { error?: string };
    logger.debug('net', `${init.method ?? 'GET'} ${scrubUrl(path)} ${res.status}`, { ms: Date.now() - started });
    if (!res.ok) throw new ApiError(res.status, body.error ?? 'failed');
    return body;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    logger.warn('net', `${scrubUrl(path)} failed`, { error: String(e) });
    throw new ApiError(0, ctrl.signal.aborted ? 'timeout' : 'offline');
  } finally {
    clearTimeout(timer);
  }
}

const json = (method: string, body?: unknown) => ({
  method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
});

export const api = {
  /** Direct phone sign-in/registration (skips SMS OTP and returns a real Supabase session). */
  directLogin: (phone: string) =>
    request<{ access_token: string; refresh_token: string }>('/auth/direct-login', { ...json('POST', { phone }), timeoutMs: 15000 }),

  me: () => request<Me>('/me', { method: 'GET' }),
  setLang: (lang: string) => request<{ ok: boolean; lang: string }>('/me/lang', json('PUT', { lang })),

  /** Save one thing: consent, her language, or one answer. Returns where she is now. */
  onboarding: (body: { lang?: string; consent?: { version: string; under18?: boolean; guardianRelation?: string }; answer?: OnbAnswer }) =>
    request<Me>('/onboarding', json('PUT', body)),

  /**
   * Voice sign-up: send a Sarvam STT transcript, get back her name and months pregnant
   * (strict JSON; either may be null when not clearly spoken, so the UI confirms before saving).
   */
  voiceExtract: (transcript: string) =>
    request<{ name: string | null; months: number | null; phone?: string | null }>('/onboarding/voice-extract', { ...json('POST', { transcript }), timeoutMs: 20000 }),

  addContact: (c: { name: string; relation: Relation; phone: string }) =>
    request<{ sms: 'sent' | 'skipped_unverified' | 'not_configured' | 'failed'; me: Me }>('/onboarding/contact', { ...json('POST', c), timeoutMs: 15000 }),

  /** Landmark voice clip (m4a) or MCP card photo (jpeg). */
  upload: (kind: 'landmark' | 'card', uri: string, mime: string) =>
    request<Me>(`/onboarding/file?kind=${kind}`, { method: 'POST', headers: { 'content-type': mime }, body: new File(uri), timeoutMs: 30000 }),

  /** Everything Home shows (the phone keeps the last one for offline use). */
  home: (lang?: string) => request<HomeBundle>(`/home${lang ? `?lang=${encodeURIComponent(lang)}` : ''}`, { method: 'GET', timeoutMs: 10000 }),

  checkupDone: (id: string) => request<HomeBundle>(`/checkups/${id}/done`, { method: 'POST' }),

  setPlan: (item: PlanItem, status: 'missing' | 'pending' | 'confirmed', value: string | null) =>
    request<HomeBundle>(`/plan/${item}`, json('PUT', { status, value })),

  /** A photo of one of her papers (a clean JPEG from lib/photo). */
  uploadPaper: (kind: PaperKind, uri: string, checkupId?: string) =>
    request<HomeBundle>(`/papers?kind=${kind}${checkupId ? `&checkupId=${checkupId}` : ''}`, {
      method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: new File(uri), timeoutMs: 30000,
    }),

  /** A 5-minute link to view one of her papers. */
  paperUrl: (ref: string) => request<{ url: string }>(`/papers/url?ref=${encodeURIComponent(ref)}`, { method: 'GET' }),

  ashasNear: (pos?: { lat: number; lng: number }) =>
    request<{ ashas: { id: string; name: string; photoUrl: string | null; village: string | null; distanceKm: number | null }[] }>(
      `/onboarding/ashas${pos ? `?lat=${pos.lat}&lng=${pos.lng}` : ''}`, { method: 'GET' }),

  placeNear: (pos: { lat: number; lng: number }) =>
    request<{ place: { village: string; district: string | null; state: string; distanceKm: number } | null }>(
      `/onboarding/place?lat=${pos.lat}&lng=${pos.lng}`, { method: 'GET' }),

  /** SOS: idempotent on the id the phone made, so the outbox can replay it. Short timeout: no internet → SIM SMS. */
  sosStart: (b: { id: string; category: SosCategory; lat?: number | null; lng?: number | null; accuracy?: number | null; startedOffline?: boolean; simSmsSent?: number; startedAt?: string }) =>
    request<SosView & { created: boolean }>('/sos', { ...json('POST', b), timeoutMs: 7000 }),
  sosOpen: () => request<{ sos: SosView | null }>('/sos/open', { method: 'GET', timeoutMs: 6000 }),
  sos: (id: string) => request<SosView & AshaSosExtra>(`/sos/${id}`, { method: 'GET', timeoutMs: 6000 }),
  sosLocation: (id: string, p: { lat: number; lng: number; accuracy: number | null }) =>
    request<{ ok: boolean }>(`/sos/${id}/location`, { ...json('POST', p), timeoutMs: 6000 }),
  sosResolve: (id: string, outcome: 'reached_facility' | 'resolved_at_home' | 'false_alarm') =>
    request<SosView>(`/sos/${id}/resolve`, { ...json('POST', { outcome }), timeoutMs: 10000 }),

  // ── Push, ASHA side, chat, Ask, check-in ─────────────────────────────────
  registerDevice: (token: string, platform: string) => request<{ ok: boolean }>('/devices', json('POST', { token, platform })),
  ashaToday: (lang?: string) => request<AshaToday>(`/asha/today${lang ? `?lang=${encodeURIComponent(lang)}` : ''}`, { method: 'GET', timeoutMs: 10000 }),
  ashaMother: (id: string, lang?: string) => request<AshaMother>(`/asha/mothers/${id}${lang ? `?lang=${encodeURIComponent(lang)}` : ''}`, { method: 'GET', timeoutMs: 10000 }),
  addMother: (b: { name: string; phone: string; village?: string; months?: number; lang?: string; lat?: number | null; lng?: number | null }) => request<{ id: string; sms: string }>('/asha/mothers', json('POST', b)),
  ashaVisitExtract: (
    motherId: string,
    b: {
      transcript: string;
      lang?: LangCode;
      mode?: 'initial' | 'followup' | 'correction';
      existing?: Partial<AshaVisitExtracted>;
    },
  ) =>
    request<{
      extracted: AshaVisitExtracted;
      missingFields: AshaVisitFieldKey[];
      capturedFields: AshaVisitFieldKey[];
      filledFields: AshaVisitFieldKey[];
    }>(`/asha/mothers/${motherId}/visit-extract`, { ...json('POST', b), timeoutMs: 25000 }),
  closer: (motherId: string, b: Record<string, unknown> & { kind: string }) => request<{ ok: boolean }>(`/asha/mothers/${motherId}/close`, json('POST', b)),
  sosAck: (id: string) => request<SosView>(`/sos/${id}/ack`, { method: 'POST' }),
  chat: (motherId?: string, lang?: string) => {
    const q = new URLSearchParams();
    if (motherId) q.set('motherId', motherId);
    if (lang) q.set('lang', lang);
    const qs = q.toString();
    return request<ChatThread>(`/chat${qs ? `?${qs}` : ''}`, { method: 'GET', timeoutMs: 8000 });
  },
  chatSend: (b: { motherId?: string; text: string; lang: string; urgent?: boolean }) =>
    request<{ id: string; created_at: string; message: ChatMsg; danger: string | null }>('/chat/send', { ...json('POST', b), timeoutMs: 12000 }),
  ask: (
    text: string,
    lang: string,
    opts?: { history?: { role: 'mother' | 'janani'; text: string }[]; handoffAlreadySent?: boolean },
  ) =>
    request<AskAnswer>('/ask', {
      ...json('POST', {
        text,
        lang,
        ...(opts?.history?.length ? { history: opts.history } : {}),
        ...(opts?.handoffAlreadySent ? { handoffAlreadySent: true } : {}),
      }),
      timeoutMs: 30000,
    }),
  checkin: (b: { mood: 'good' | 'okay' | 'low'; answers?: Record<string, string>; phoneTime?: string }) => request<{ ok: boolean }>('/checkins', json('POST', b)),

  /** Live speech for a line with her name in it, or any text without a bundled clip. */
  tts: (text: string, lang: string) =>
    request<{ url: string; cached: boolean; expiresInSec: number }>('/tts', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, lang }), timeoutMs: 6000,
    }),

  /** Transcribe a recorded clip. `question` gives the safety check its context. */
  stt: (uri: string, lang: string, question?: string) => {
    const q = new URLSearchParams({ lang, ...(question ? { q: question } : {}) });
    return request<{ text: string; lang: string | null; safety: unknown; ms: number }>(`/stt?${q}`, {
      method: 'POST', headers: { 'content-type': 'audio/mp4' }, body: new File(uri), timeoutMs: 15000,
    });
  },
};

export type AlertRow = {
  id: string;
  mother_id: string;
  type: string;
  severity: string;
  payload: Record<string, unknown>;
  created_at: string;
  ack_at: string | null;
  name: string | null;
  village?: string | null;
  phone?: string | null;
};
export type AshaMotherSummary = {
  id: string;
  name: string | null;
  age: number | null;
  village: string | null;
  status: string;
  phone?: string | null;
  edd: string | null;
  month: number | null;
  weeks: number | null;
  rchStatus: string;
  rchNumber: string | null;
  rchType?: RchType | null;
  gravida: number | null;
  firstPregnancy: boolean;
  nearbyHospital?: string | null;
  primaryContact?: { name: string; phone: string } | null;
  hasActiveSos: boolean;
  activeSosId: string | null;
  activeSosAt: string | null;
  dangerSigns: string[];
  conditions: string[];
  planCount: number;
  lastCheckupAt: string | null;
  nextCheckupAt: string | null;
  hasOverdueCheckup: boolean;
  lastTalkAt: string | null;
};
export type AshaToday = {
  asha: { id: string; name: string; lang: string; district?: string | null; villageIds?: string[] };
  emergencies: AlertRow[];
  visits: { motherId: string; name: string | null; village: string | null; reasons: string[] }[];
  paperwork: { rchMissing: { motherId: string; name: string | null }[]; schemesPending: { motherId: string; name: string | null; scheme: string }[] };
  otherAlerts: AlertRow[];
  allAlerts?: AlertRow[];
  unreadChats: { motherId: string; name: string | null; unread?: number; lastText?: string | null }[];
  mothers: AshaMotherSummary[];
};
export type AshaMother = {
  bundle: HomeBundle;
  phone: string | null;
  age?: number | null;
  gravida?: number | null;
  rchNumber: string | null;
  facts?: Record<string, unknown>;
  emergencyContacts?: { name: string; relation: string | null; phone: string; priority: number }[];
  checkins?: { id: string; week: number | null; mood: string | null; answers: Record<string, unknown>; created_at: string }[];
  alerts: (Omit<AlertRow, 'mother_id' | 'name'> & { resolved_at: string | null })[];
  visits: { id: string; visited_at: string; note_text: string | null; summary: { text: string } | null }[];
  asks: { at: string; detail: { q: string; category: string } }[];
  timeline: { at: string; kind: string; channel: string; status: string | null }[];
};
export type ChatMsg = { id: string; sender_role: 'mother' | 'asha' | 'system'; orig_lang: string; orig_text: string; translations: Record<string, string>; urgent: boolean; read_at: string | null; created_at: string };
export type ChatThread = { motherId: string; motherName: string | null; motherLang: string; ashaName: string | null; lang: string; messages: ChatMsg[] };
export type AskAnswer = {
  danger: string | null;
  safety?: string;
  faq: string | null;
  escalate: boolean;
  category: string;
  message?: string;
  reply?: string;
  handoffSent?: boolean;
  closing?: boolean;
};
export type AshaSosExtra = { motherId?: string; mother?: { name: string; phone: string | null; village: string | null } | null; at?: { lat: number; lng: number; accuracy: number | null; at: string } | null };
