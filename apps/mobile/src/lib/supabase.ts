import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import Storage from 'expo-sqlite/kv-store';
import { AppState } from 'react-native';

import { env } from '@/lib/env';
import { logger } from '@/lib/log';

/**
 * Supabase client for login only (phone OTP) and, later, Realtime. Uses the public key;
 * row-level security decides what she can read. The session is kept in SQLite.
 */
export const supabase: SupabaseClient | null = env.supabaseUrl && env.supabaseAnonKey
  ? createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: {
        storage: {
          getItem: (k) => Storage.getItemSync(k),
          setItem: (k, v) => Storage.setItemSync(k, v),
          removeItem: (k) => { Storage.removeItemSync(k); },
        },
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

if (supabase) {
  // Refresh the token only while the app is open (Supabase's advice for React Native).
  AppState.addEventListener('change', (s) => {
    if (s === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
} else {
  logger.warn('app', 'Supabase is not configured: login is off');
}
