export type PushMessage = {
  to: string[];
  title: string;
  body: string;
  data?: Record<string, unknown>;
  /** Android notification channel (created by the app): 'sos' rings loudly, 'default' does not. */
  channelId?: 'sos' | 'default';
};

export type PushResult =
  | { status: 'sent'; ids: string[]; failed: number }
  | { status: 'no_device' }
  | { status: 'not_configured' }
  | { status: 'failed'; code: string };

export interface Push {
  send(m: PushMessage): Promise<PushResult>;
}

/**
 * Expo push service (FCM on Android underneath). One request for all of a person's devices.
 * Tickets with errors (e.g. DeviceNotRegistered) count as failed; the token is left for the
 * next registration to replace.
 */
export function makeExpoPush(accessToken: string, fetcher: typeof fetch = fetch): Push {
  return {
    async send(m) {
      const to = m.to.filter((t) => /^Expo(nent)?PushToken\[.+\]$/.test(t));
      if (!to.length) return { status: 'no_device' };
      try {
        const res = await fetcher('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify(to.map((t) => ({
            to: t, title: m.title, body: m.body, data: m.data ?? {}, sound: 'default', priority: 'high',
            channelId: m.channelId ?? 'default', interruptionLevel: m.channelId === 'sos' ? 'time-sensitive' : 'active',
          }))),
          signal: AbortSignal.timeout(8_000),
        });
        const json = (await res.json().catch(() => ({}))) as { data?: { status: string; id?: string }[] };
        if (!res.ok || !Array.isArray(json.data)) return { status: 'failed', code: String(res.status) };
        const ids = json.data.filter((t) => t.status === 'ok' && t.id).map((t) => t.id!);
        if (!ids.length) return { status: 'failed', code: 'all_tickets_failed' };
        return { status: 'sent', ids, failed: json.data.length - ids.length };
      } catch (e) {
        return { status: 'failed', code: (e as Error).name === 'TimeoutError' ? 'timeout' : 'network' };
      }
    },
  };
}
