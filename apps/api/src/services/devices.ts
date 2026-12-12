import type { SupabaseClient } from '@supabase/supabase-js';

/** Expo push tokens, one row per installed app (devices table). */
export interface DeviceStore {
  register(userId: string, d: { token: string; platform: 'android' | 'ios'; appVersion: string | null }): Promise<void>;
  forget(userId: string, token: string): Promise<void>;
}

export function supabaseDeviceStore(db: SupabaseClient): DeviceStore {
  return {
    async register(userId, d) {
      // A token moves to whoever signed in last on that phone (shared phones, test sign-outs).
      const { error } = await db.from('devices').upsert(
        { user_id: userId, expo_push_token: d.token, platform: d.platform, app_version: d.appVersion, last_seen_at: new Date().toISOString() },
        { onConflict: 'expo_push_token' },
      );
      if (error) throw new Error(`device register: ${error.message}`);
    },
    async forget(userId, token) {
      const { error } = await db.from('devices').delete().eq('user_id', userId).eq('expo_push_token', token);
      if (error) throw new Error(`device forget: ${error.message}`);
    },
  };
}
