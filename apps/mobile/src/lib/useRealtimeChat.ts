import type { LangCode } from '@janani/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { api, type ChatMsg, type ChatThread } from '@/lib/api';
import { logger } from '@/lib/log';
import { flush, pending } from '@/lib/outbox';
import { supabase } from '@/lib/supabase';

type ChatRowPayload = {
  id: string;
  mother_id: string;
  sender_role: 'mother' | 'asha' | 'system';
  orig_lang: string;
  orig_text: string | null;
  translations: Record<string, string> | null;
  urgent: boolean;
  read_at: string | null;
  created_at: string;
};

function toChatMsg(row: ChatRowPayload): ChatMsg {
  return {
    id: row.id,
    sender_role: row.sender_role,
    orig_lang: row.orig_lang,
    orig_text: row.orig_text ?? '',
    translations: row.translations ?? {},
    urgent: !!row.urgent,
    read_at: row.read_at ?? null,
    created_at: row.created_at,
  };
}

function upsertMessage(list: ChatMsg[], msg: ChatMsg): ChatMsg[] {
  const idx = list.findIndex((m) => m.id === msg.id);
  if (idx >= 0) {
    const next = [...list];
    next[idx] = { ...next[idx]!, ...msg };
    return next;
  }
  return [...list, msg].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/**
 * Real-time Mother ↔ ASHA chat thread backed by Supabase Realtime (postgres_changes on chat_messages).
 * - Initial load via GET /chat?lang=<myLang> (which also backfills missing translations).
 * - Sub-second live INSERT/UPDATE delivery over WebSocket with zero polling.
 * - Marks incoming messages from the other party read immediately via RLS.
 * - Re-syncs automatically on AppState foreground and channel reconnects.
 */
export function useRealtimeChat(opts: {
  motherId?: string;
  lang: LangCode;
  role: 'mother' | 'asha';
}) {
  const { motherId, lang, role } = opts;
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [connected, setConnected] = useState(false);
  const langRef = useRef(lang);
  langRef.current = lang;
  const roleRef = useRef(role);
  roleRef.current = role;

  const reload = useCallback(async () => {
    try {
      if (pending().length) await flush();
      const data = await api.chat(motherId, langRef.current);
      setThread(data);
    } catch (e) {
      logger.warn('net', 'chat thread load failed', { error: String(e) });
    }
  }, [motherId]);

  // Initial load and re-load when viewer language changes (triggers server-side translation backfill).
  useEffect(() => {
    void reload();
  }, [reload, lang]);

  // Re-sync when returning to foreground.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void reload();
    });
    return () => sub.remove();
  }, [reload]);

  const threadMotherId = motherId ?? thread?.motherId ?? null;

  // Live Supabase Realtime subscription for this mother's thread.
  useEffect(() => {
    if (!supabase || !threadMotherId) return;
    const sb = supabase;
    const channel = sb
      .channel(`chat:${threadMotherId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `mother_id=eq.${threadMotherId}` },
        (payload) => {
          const row = payload.new as ChatRowPayload;
          if (!row?.id) return;
          const msg = toChatMsg(row);
          setThread((prev) => (prev ? { ...prev, messages: upsertMessage(prev.messages, msg) } : prev));

          // Mark incoming message from the other party as read right away (RLS allows read_at update).
          if (msg.sender_role !== roleRef.current && msg.sender_role !== 'system' && !msg.read_at) {
            void sb.from('chat_messages').update({ read_at: new Date().toISOString() }).eq('id', msg.id).then(({ error }) => {
              if (error) logger.warn('net', 'chat mark read failed', { error: error.message });
            });
          }

          // If a translation for our active language wasn't stored yet (e.g. right after language switch), backfill.
          const viewerLang = langRef.current;
          if (msg.orig_lang !== viewerLang && !msg.translations?.[viewerLang]) {
            void reload();
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chat_messages', filter: `mother_id=eq.${threadMotherId}` },
        (payload) => {
          const row = payload.new as ChatRowPayload;
          if (!row?.id) return;
          const msg = toChatMsg(row);
          setThread((prev) => (prev ? { ...prev, messages: upsertMessage(prev.messages, msg) } : prev));
        },
      )
      .subscribe((status) => {
        logger.debug('net', 'chat realtime status', { status, motherId: threadMotherId });
        const isUp = status === 'SUBSCRIBED';
        setConnected(isUp);
        if (isUp) void reload();
      });

    return () => {
      setConnected(false);
      void sb.removeChannel(channel);
    };
  }, [threadMotherId, reload]);

  /** Immediately insert a confirmed message returned by POST /chat/send (deduplicated with Realtime INSERT). */
  const appendMessage = useCallback((msg: ChatMsg) => {
    setThread((prev) => (prev ? { ...prev, messages: upsertMessage(prev.messages, msg) } : prev));
  }, []);

  return { thread, connected, reload, appendMessage };
}
