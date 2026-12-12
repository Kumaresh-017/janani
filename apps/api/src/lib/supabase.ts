import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Config } from '../env.js';

/**
 * Server-side Supabase client with the secret key. It bypasses row-level security,
 * so every route that uses it must check who is asking first (see lib/auth.ts).
 * Null when the keys are not set (development before the project exists).
 */
export function adminClient(config: Config): SupabaseClient | null {
  if (!config.SUPABASE_URL || !config.SUPABASE_SERVICE_ROLE_KEY) return null;
  return createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { 'x-client-info': 'janani-api' } },
  });
}
