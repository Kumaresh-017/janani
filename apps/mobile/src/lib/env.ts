/**
 * Public (bundled) config. Only EXPO_PUBLIC_* values, read with dot notation so Expo inlines them.
 * Never put a secret here: anything in the app can be extracted from the APK.
 */
export const env = {
  apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? '',
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  demoMode: process.env.EXPO_PUBLIC_DEMO_MODE !== 'false',
  demoEmergencyNumber: process.env.EXPO_PUBLIC_DEMO_EMERGENCY_NUMBER ?? '',
  demoState: process.env.EXPO_PUBLIC_DEMO_STATE ?? 'TN',
  debugTools: process.env.EXPO_PUBLIC_DEBUG_TOOLS === 'true',
} as const;

/** Names of public settings that are still empty (shown on the debug screen; values never logged). */
export function missingEnv(): string[] {
  const out: string[] = [];
  if (!env.apiBaseUrl) out.push('EXPO_PUBLIC_API_BASE_URL');
  if (!env.supabaseUrl) out.push('EXPO_PUBLIC_SUPABASE_URL');
  if (!env.supabaseAnonKey) out.push('EXPO_PUBLIC_SUPABASE_ANON_KEY');
  if (env.demoMode && !env.demoEmergencyNumber) out.push('EXPO_PUBLIC_DEMO_EMERGENCY_NUMBER');
  return out;
}
