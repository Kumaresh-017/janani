import { homeView, todayIso, type HomeBundle, type HomeView } from '@janani/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';

import { api, ApiError } from '@/lib/api';
import { logger } from '@/lib/log';
import { flush, pending } from '@/lib/outbox';
import { prefs, type ActiveSos } from '@/lib/prefs';
import { useLang } from '@/lib/session';

/**
 * Home's data: the saved bundle at once (works in airplane mode), then a fresh one from the
 * server. The "today" parts (month, next thing, timeline) are worked out on the phone, so they
 * stay right on a day with no internet.
 */
export function useHome() {
  const lang = useLang();
  const [bundle, setBundle] = useState<HomeBundle | null>(() => prefs.cachedHome());
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(false);
  const [today, setToday] = useState(() => todayIso());
  const [activeSos, setActiveSos] = useState<ActiveSos | null>(() => prefs.activeSos());

  const accept = useCallback((b: HomeBundle) => {
    setBundle(b);
    setOffline(false);
    prefs.setCachedHome(b);
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    setToday(todayIso());
    try {
      accept(await api.home(lang));
      // Online again: send what waited (an SOS started with no internet), then check the SOS banner.
      if (pending().length) await flush().catch(() => 0);
      const local = prefs.activeSos();
      if (local && !pending().length) {
        const { sos } = await api.sosOpen().catch(() => ({ sos: undefined }));
        if (sos === null) prefs.setActiveSos(null);
      }
    } catch (e) {
      const code = e instanceof ApiError ? e.code : String(e);
      logger.warn('app', 'could not load /home', { code });
      if (code === 'offline' || code === 'timeout') setOffline(true);
    } finally {
      setActiveSos(prefs.activeSos());
      setLoading(false);
    }
  }, [accept, lang]);

  useEffect(() => { void reload(); }, [reload]);
  // Coming back to the app (next morning, after a call): refresh.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void reload(); });
    return () => sub.remove();
  }, [reload]);

  // Back from the SOS screen: show or hide the "help is on the way" banner.
  useFocusEffect(useCallback(() => { setActiveSos(prefs.activeSos()); }, []));

  const view: HomeView | null = useMemo(() => (bundle ? homeView(bundle, today) : null), [bundle, today]);
  return { bundle, view, today, offline, loading, reload, accept, activeSos };
}
