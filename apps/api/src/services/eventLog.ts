import type { SupabaseClient } from '@supabase/supabase-js';
import type { FastifyBaseLogger } from 'fastify';
import { scrubDeep } from '../lib/scrub.js';

export const EVENT_CHANNELS = ['push', 'sms', 'sim_sms', 'call', 'app', 'realtime', 'cron', 'system'] as const;
export type EventChannel = (typeof EVENT_CHANNELS)[number];

/**
 * One row of the audit trail (`event_log`), shown on the ASHA's activity timeline and in demos.
 * kind is dotted: sos.started, sms.sent, call.completed, push.sent, twilio.skipped_unverified …
 */
export type EventInput = {
  kind: string;
  channel?: EventChannel;
  status?: string;
  actorId?: string | null;
  motherId?: string | null;
  sosId?: string | null;
  detail?: Record<string, unknown>;
};

export interface EventLog {
  /** Write one event. Never throws: a logging failure must not break an SOS. Returns the row id. */
  record(e: EventInput): Promise<number | null>;
}

export function makeEventLog(db: SupabaseClient | null, log: FastifyBaseLogger, secrets: readonly string[] = []): EventLog {
  return {
    async record(e) {
      // Phone numbers keep only their last 4 digits; secrets never reach the table.
      const detail = scrubDeep(e.detail ?? {}, secrets) as Record<string, unknown>;
      log.info({ event: e.kind, channel: e.channel, status: e.status, motherId: e.motherId, sosId: e.sosId, detail }, 'event');
      if (!db) return null;
      try {
        const { data, error } = await db
          .from('event_log')
          .insert({
            kind: e.kind,
            channel: e.channel ?? null,
            status: e.status ?? null,
            actor_id: e.actorId ?? null,
            mother_id: e.motherId ?? null,
            sos_id: e.sosId ?? null,
            detail,
          })
          .select('id')
          .single();
        if (error) throw error;
        return Number(data.id);
      } catch (err) {
        log.warn({ err, event: e.kind }, 'event_log insert failed');
        return null;
      }
    },
  };
}
