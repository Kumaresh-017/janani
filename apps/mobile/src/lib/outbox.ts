import type { SosCategory } from '@janani/shared';

import { api, ApiError } from '@/lib/api';
import { logger } from '@/lib/log';
import { prefs } from '@/lib/prefs';

/**
 * Writes made with no internet, sent in order when it comes back. The SOS start is safe to
 * replay: the server is idempotent on the id the phone made (her family already got the SIM SMS;
 * this tells her ASHA's app, starts the live link and the escalation ladder).
 */
export type OutboxItem =
  | { kind: 'sos.start'; at: string; body: { id: string; category: SosCategory; lat?: number | null; lng?: number | null; accuracy?: number | null; simSmsSent?: number; startedAt: string } }
  | { kind: 'sos.resolve'; at: string; id: string; outcome: 'reached_facility' | 'resolved_at_home' | 'false_alarm' }
  | { kind: 'chat.send'; at: string; body: { motherId?: string; text: string; lang: string; urgent?: boolean } };

export function enqueue(item: OutboxItem): void {
  prefs.setOutbox([...prefs.outbox<OutboxItem>(), item]);
  logger.info('outbox', `queued ${item.kind}`, { size: prefs.outbox().length });
}

export const pending = (): OutboxItem[] => prefs.outbox<OutboxItem>();

let running: Promise<number> | null = null;

/** Emergencies first: sos.start / sos.resolve jump ahead of chat.send so a stuck chat item never blocks an SOS. */
const rank = (item: OutboxItem): number => (item.kind === 'chat.send' ? 1 : 0);

/** Send what is waiting. Stops at the first network failure; drops items the server refuses. Returns how many went. */
export function flush(): Promise<number> {
  running ??= (async () => {
    let sent = 0;
    // Reorder the stored queue so SOS items sync before chat (stable within each group).
    prefs.setOutbox([...pending()].sort((a, b) => rank(a) - rank(b)));
    try {
      for (const item of pending()) {
        try {
          if (item.kind === 'sos.start') await api.sosStart({ ...item.body, startedOffline: true });
          else if (item.kind === 'sos.resolve') await api.sosResolve(item.id, item.outcome);
          else await api.chatSend(item.body);
          sent++;
        } catch (e) {
          const status = e instanceof ApiError ? e.status : 0;
          // No internet, server down or busy: try again later, keeping the order.
          if (status === 0 || status >= 500 || status === 429 || status === 401) break;
          logger.warn('outbox', `dropped ${item.kind}`, { status });
        }
        prefs.setOutbox(pending().slice(1));
      }
    } finally {
      running = null;
    }
    if (sent) logger.info('outbox', `sent ${sent}`);
    return sent;
  })();
  return running;
}
