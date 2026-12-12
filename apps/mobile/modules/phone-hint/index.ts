import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid, Platform } from 'react-native';

/**
 * Automatic phone number detection (Android only):
 *  1. Silent SIM read via SubscriptionManager / TelephonyManager (requests READ_PHONE_NUMBERS).
 *  2. Fallback to Google "Phone Number Hint" system sheet (no permission needed).
 * Null on iOS, web, and dev builds where the native module isn't linked, so the caller
 * falls back to manual entry. See android/…/PhoneHintModule.kt.
 */
type PhoneHint = {
  /** Reads the SIM number silently if READ_PHONE_NUMBERS / READ_PHONE_STATE is granted. */
  getSimPhoneNumber(): Promise<string | null>;
  /** Resolves to the chosen number (E.164, e.g. +919876543210) or null if dismissed/unavailable. */
  getPhoneNumberHint(): Promise<string | null>;
};

const native = requireOptionalNativeModule<PhoneHint>('PhoneHint');

/** Request phone number permission on Android and read the SIM number silently. */
export async function getSimPhoneNumber(): Promise<string | null> {
  if (!native || Platform.OS !== 'android') return null;
  try {
    const perm = Number(Platform.Version) >= 26
      ? PermissionsAndroid.PERMISSIONS.READ_PHONE_NUMBERS
      : PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE;
    const status = await PermissionsAndroid.request(perm);
    if (status !== PermissionsAndroid.RESULTS.GRANTED) return null;
    return (await native.getSimPhoneNumber()) ?? null;
  } catch {
    return null;
  }
}

/** Ask for the SIM number via the system hint sheet. Returns null when unavailable or dismissed. */
export async function getPhoneNumberHint(): Promise<string | null> {
  if (!native) return null;
  try {
    return (await native.getPhoneNumberHint()) ?? null;
  } catch {
    return null;
  }
}

/** Try silent SIM detection first, then fall back to the Google Phone Number Hint sheet. */
export async function detectPhoneNumber(): Promise<string | null> {
  const sim = await getSimPhoneNumber();
  if (sim) return sim;
  return getPhoneNumberHint();
}

/** Whether the native hint module is linked (Android build with Play Services). */
export const hasPhoneHint = !!native;
