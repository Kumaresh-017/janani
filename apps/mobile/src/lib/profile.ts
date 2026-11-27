import * as SecureStore from 'expo-secure-store';

import type { Language } from '@/i18n';

const KEY = 'matrivani_profile_v1';

export type Profile = {
  name: string;
  phone: string;
  language: Language;
  greetingSeen?: boolean;
};

export async function loadProfile(): Promise<Profile | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Profile;
  } catch {
    return null;
  }
}

export async function saveProfile(profile: Profile): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(profile));
}
