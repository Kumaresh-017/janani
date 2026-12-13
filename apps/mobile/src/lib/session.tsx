import { isLangCode, type LangCode } from '@janani/shared';
import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { api, ApiError, setAuthTokenProvider, type Me } from '@/lib/api';
import { logger } from '@/lib/log';
import { prefs } from '@/lib/prefs';
import { supabase } from '@/lib/supabase';

type SessionCtx = {
  /** Stored language and login have been read. */
  ready: boolean;
  lang: LangCode | null;
  setLang: (l: LangCode) => void;
  session: Session | null;
  me: Me | null;
  meError: string | null;
  setMe: (m: Me) => void;
  /** Reload /me (after login, or on retry). Sends consent given before login first. */
  refresh: () => Promise<Me | null>;
  signOut: () => Promise<void>;
  /** Sign out and forget language and consent too: the first-run flow starts again. */
  startOver: () => Promise<void>;
};

const Ctx = createContext<SessionCtx | null>(null);

setAuthTokenProvider(async () => (supabase ? (await supabase.auth.getSession()).data.session?.access_token ?? null : null));

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [lang, setLangState] = useState<LangCode | null>(() => prefs.lang());
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const loading = useRef<Promise<Me | null> | null>(null);

  useEffect(() => {
    if (!supabase) { setReady(true); return; }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      logger.info('app', `auth ${event}`);
      setSession(s);
      if (!s) setMe(null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const setLang = useCallback((l: LangCode) => {
    prefs.setLang(l);
    setLangState(l);
    if (session) void api.setLang(l).catch(() => {});
  }, [session]);

  const refresh = useCallback(async () => {
    if (loading.current) return loading.current;
    loading.current = (async () => {
      try {
        let m = await api.me();
        // Consent was given out loud before she had a login: store it now.
        const pending = prefs.consent();
        if (m.role === 'mother' && m.onboarding && !m.onboarding.consented && pending) {
          m = await api.onboarding({ lang: lang ?? undefined, consent: { version: pending.version, under18: pending.under18, guardianRelation: pending.guardianRelation } });
          prefs.setConsent(null);
        } else if (m.onboarding?.consented) prefs.setConsent(null);
        // Name captured before phone login: sync it now.
        const pendingName = prefs.pendingName();
        if (m.role === 'mother' && m.onboarding?.consented && pendingName && !m.mother?.name) {
          m = await api.onboarding({ answer: { step: 'name', name: pendingName } });
          prefs.setPendingName(null);
        } else if (m.mother?.name) prefs.setPendingName(null);
        // Her language from the server wins on a new phone; the one she just picked wins otherwise.
        if (!lang && isLangCode(m.lang)) {
          prefs.setLang(m.lang);
          setLangState(m.lang);
        } else if (lang && m.lang !== lang) {
          if (m.role === 'mother' && m.mother) m = await api.onboarding({ lang });
          else if (m.role === 'asha') {
            await api.setLang(lang).catch(() => {});
            m = { ...m, lang };
          }
        }
        setMe(m);
        setMeError(null);
        prefs.setCachedMe(m);
        return m;
      } catch (e) {
        const code = e instanceof ApiError ? e.code : 'failed';
        logger.warn('app', 'could not load /me', { code });
        // No internet: open from what the phone saved last time (Home works offline).
        const cached = code === 'offline' || code === 'timeout' ? prefs.cachedMe<Me>() : null;
        if (cached) {
          setMe(cached);
          setMeError(null);
          return cached;
        }
        // Her login is no longer valid (expired, or removed on the server): retrying can't help,
        // so sign out and let her log in again with her number. Her language stays.
        if (e instanceof ApiError && (e.status === 401 || e.code === 'no_profile')) {
          await supabase?.auth.signOut();
          prefs.clearAccount();
          setMe(null);
          setMeError(null);
          return null;
        }
        setMeError(code);
        return null;
      } finally {
        loading.current = null;
      }
    })();
    return loading.current;
  }, [lang, setLang]);

  useEffect(() => { if (session && !me) void refresh(); }, [session, me, refresh]);

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut();
    prefs.clearAccount();
    setMe(null);
  }, []);

  const startOver = useCallback(async () => {
    await signOut();
    prefs.clear();
    setLangState(null);
  }, [signOut]);

  const value = useMemo(() => ({ ready, lang, setLang, session, me, meError, setMe, refresh, signOut, startOver }),
    [ready, lang, setLang, session, me, meError, refresh, signOut, startOver]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useSession outside SessionProvider');
  return c;
}

/** Her language; screens after the language picker can rely on it. */
export function useLang(): LangCode {
  return useSession().lang ?? 'en';
}
