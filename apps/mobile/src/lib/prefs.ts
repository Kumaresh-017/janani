import { isLangCode, type HomeBundle, type LangCode, type SosCategory } from '@janani/shared';
import Storage from 'expo-sqlite/kv-store';

/**
 * Small things kept on the phone between launches (SQLite key-value store, synchronous, in the
 * app's private storage). The login session lives in Supabase's own storage key. Her cached Home
 * (her health data and her contacts' numbers) is removed when she signs out.
 */
const K = {
  lang: 'janani.lang', consent: 'janani.consent', phone: 'janani.phone', pendingName: 'janani.pendingName',
  me: 'janani.me', home: 'janani.home', briefed: 'janani.briefed',
  sos: 'janani.sos', outbox: 'janani.outbox', sosPerms: 'janani.sosPerms', permsRequested: 'janani.permsRequested',
} as const;

/** The SOS she is in (so Home can bring her back to "Help is coming" after a restart). */
export type ActiveSos = { id: string; category: SosCategory; startedAt: string; offline: boolean; called?: boolean };

/** Consent given out loud before login; sent to the server right after the OTP. */
export type PendingConsent = { version: string; at: string; under18: boolean; guardianRelation?: string };

export const prefs = {
  lang(): LangCode | null {
    const v = Storage.getItemSync(K.lang);
    return isLangCode(v) ? v : null;
  },
  setLang(l: LangCode) { Storage.setItemSync(K.lang, l); },

  consent(): PendingConsent | null {
    try { return JSON.parse(Storage.getItemSync(K.consent) ?? 'null'); } catch { return null; }
  },
  setConsent(c: PendingConsent | null) {
    if (c) Storage.setItemSync(K.consent, JSON.stringify(c));
    else Storage.removeItemSync(K.consent);
  },

  /** The number she typed (so the code screen can show it and resend). */
  phone(): string | null { return Storage.getItemSync(K.phone); },
  setPhone(p: string | null) {
    if (p) Storage.setItemSync(K.phone, p);
    else Storage.removeItemSync(K.phone);
  },

  /** Name captured before phone login; synced to /onboarding right after sign-in. */
  pendingName(): string | null { return Storage.getItemSync(K.pendingName); },
  setPendingName(name: string | null) {
    if (name) Storage.setItemSync(K.pendingName, name);
    else Storage.removeItemSync(K.pendingName);
  },

  /** Last /me and /home answers: Home opens from these with no internet (airplane mode). */
  cachedMe<T>(): T | null { return read<T>(K.me); },
  setCachedMe(v: unknown | null) { write(K.me, v); },
  cachedHome(): HomeBundle | null {
    const b = read<HomeBundle>(K.home);
    return b && b.v === 1 ? b : null;
  },
  setCachedHome(v: HomeBundle | null) { write(K.home, v); },

  /** Day (YYYY-MM-DD) of the last daily briefing: it plays once a day. */
  briefedOn(): string | null { return Storage.getItemSync(K.briefed); },
  setBriefedOn(day: string) { Storage.setItemSync(K.briefed, day); },

  activeSos(): ActiveSos | null { return read<ActiveSos>(K.sos); },
  setActiveSos(v: ActiveSos | null) { write(K.sos, v); },

  /** Writes waiting for the internet (lib/outbox.ts). */
  outbox<T>(): T[] { return read<T[]>(K.outbox) ?? []; },
  setOutbox(v: unknown[]) { write(K.outbox, v.length ? v : null); },

  /** Android SMS/call permissions were asked for once. */
  sosPermsAsked(): boolean { return Storage.getItemSync(K.sosPerms) === '1'; },
  setSosPermsAsked() { Storage.setItemSync(K.sosPerms, '1'); },

  /** Startup permissions batch was asked for once. */
  permsRequested(): boolean { return Storage.getItemSync(K.permsRequested) === '1'; },
  setPermsRequested() { Storage.setItemSync(K.permsRequested, '1'); },

  /** Start over: language, consent and login are forgotten (debug screen). */
  clear() { for (const k of Object.values(K)) Storage.removeItemSync(k); },
  /** Sign out: her data goes from the phone; language and consent stay. */
  clearAccount() { for (const k of [K.me, K.home, K.briefed, K.phone, K.pendingName, K.sos, K.outbox]) Storage.removeItemSync(k); },
};

function read<T>(key: string): T | null {
  try { return JSON.parse(Storage.getItemSync(key) ?? 'null') as T | null; } catch { return null; }
}
function write(key: string, v: unknown | null) {
  if (v == null) Storage.removeItemSync(key);
  else Storage.setItemSync(key, JSON.stringify(v));
}
