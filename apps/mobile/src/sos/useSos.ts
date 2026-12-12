import { signText, sosSimSms, sosTicks, type HomeBundle, type LangCode, type SosCategory, type SosTicks, type SosView } from '@janani/shared';
import { uuid } from 'expo';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';

import { api, ApiError } from '@/lib/api';
import { logger } from '@/lib/log';
import { enqueue, flush, pending } from '@/lib/outbox';
import { prefs, type ActiveSos } from '@/lib/prefs';
import { simSms, type SmsOutcome } from '@/lib/telephony';

type Fix = { lat: number; lng: number; accuracy: number | null };

/** Her position without waiting: last known if already allowed (never a permission prompt mid-emergency). */
async function quickFix(): Promise<Fix | null> {
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
    const p = await Location.getLastKnownPositionAsync({ maxAge: 30 * 60_000 });
    return p ? { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy ?? null } : null;
  } catch {
    return null;
  }
}

async function freshFix(): Promise<Fix | null> {
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
    const p = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((res) => setTimeout(() => res(null), 12_000)),
    ]);
    return p ? { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy ?? null } : null;
  } catch {
    return null;
  }
}

/**
 * One SOS from the phone's side (docs/user-flows.md §3):
 * online → POST /sos (server: push, SMS, call to her ASHA; SMS to family);
 * no internet → SMS from her own SIM to her ASHA and family, and the start waits in the outbox.
 * Then it keeps the status fresh, shares her position every 30 s, and closes it.
 */
export function useSos(lang: LangCode, bundle: HomeBundle | null) {
  const [active, setActive] = useState<ActiveSos | null>(() => prefs.activeSos());
  const [view, setView] = useState<SosView | null>(null);
  const [sim, setSim] = useState<SmsOutcome | null>(null);
  const [sending, setSending] = useState(false);
  const started = useRef(false);

  const save = (a: ActiveSos | null) => { prefs.setActiveSos(a); setActive(a); };

  const start = useCallback(async (category: SosCategory) => {
    if (started.current) return;
    started.current = true;
    setSending(true);
    const id = uuid.v4();
    const startedAt = new Date().toISOString();
    save({ id, category, startedAt, offline: false });
    const fix = await quickFix();
    logger.info('sos', 'start', { category, hasFix: !!fix });
    try {
      const v = await api.sosStart({ id, category, lat: fix?.lat ?? null, lng: fix?.lng ?? null, accuracy: fix?.accuracy ?? null, startedAt });
      setView(v);
    } catch (e) {
      // Whatever went wrong, her people must still hear: SMS from her own SIM.
      const status = e instanceof ApiError ? e.status : 0;
      logger.warn('sos', 'server unreachable, using SIM', { status, code: e instanceof ApiError ? e.code : String(e) });
      const to = [bundle?.asha?.phone, ...(bundle?.contacts ?? []).map((c) => c.phone)].filter((x): x is string => !!x);
      const body = sosSimSms(lang, bundle?.mother.name ?? '', signText(category, lang), fix);
      const r = await simSms(to, body);
      setSim(r);
      logger.info('sos', `sim sms: ${r.how}`, { count: r.count });
      if (status === 0 || status >= 500 || status === 429) {
        enqueue({ kind: 'sos.start', at: startedAt, body: { id, category, lat: fix?.lat ?? null, lng: fix?.lng ?? null, accuracy: fix?.accuracy ?? null, simSmsSent: r.count, startedAt } });
      }
      save({ id, category, startedAt, offline: true });
    } finally {
      setSending(false);
    }
    // A better position a little later, for the live link.
    void freshFix().then((f) => f && api.sosLocation(id, f).catch(() => {}));
  }, [bundle, lang]);

  const markCalled = useCallback(() => {
    const a = prefs.activeSos();
    if (a) save({ ...a, called: true });
  }, []);

  // While it is open: replay the outbox if needed, refresh the status (2 s), share position (30 s).
  useEffect(() => {
    if (!active) return;
    let stop = false;
    const refresh = async () => {
      if (pending().length) await flush().catch(() => 0);
      try {
        const v = await api.sos(active.id);
        if (!stop) setView(v);
        if (active.offline && !pending().some((p) => p.kind === 'sos.start')) save({ ...active, offline: false });
      } catch { /* offline: keep what we have */ }
    };
    void refresh();
    const t1 = setInterval(refresh, 2000);
    const t2 = setInterval(async () => {
      const f = await freshFix();
      if (f && !stop) api.sosLocation(active.id, f).catch(() => {});
    }, 30_000);
    return () => { stop = true; clearInterval(t1); clearInterval(t2); };
  }, [active?.id, active?.offline]);

  const close = useCallback(async (outcome: 'reached_facility' | 'resolved_at_home' | 'false_alarm') => {
    const a = prefs.activeSos();
    if (!a) return;
    logger.info('sos', 'close', { outcome });
    try {
      await api.sosResolve(a.id, outcome);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 0 || status >= 500) enqueue({ kind: 'sos.resolve', at: new Date().toISOString(), id: a.id, outcome });
    }
    save(null);
    started.current = false;
  }, []);

  // Ticks from the server; with no server, from what the phone itself did.
  const ticks: SosTicks = view
    ? sosTicks(view.channels, view.status)
    : { ashaTold: false, familyTold: !!sim && (sim.how === 'sent' || sim.how === 'simulated') && sim.count > 0, ashaComing: false };
  if (sim && (sim.how === 'sent' || sim.how === 'simulated') && sim.count > 0) ticks.familyTold = true;

  return { active, view, sim, sending, ticks, start, close, markCalled };
}
