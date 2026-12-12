import { requestRecordingPermissionsAsync } from 'expo-audio';
import * as Device from 'expo-device';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { PermissionsAndroid, Platform } from 'react-native';

import { logger } from '@/lib/log';
import { prefs } from '@/lib/prefs';

let inFlight: Promise<void> | null = null;

/**
 * Request every runtime permission the app needs right when the app opens (once per install),
 * so OS dialogs never interrupt the voice-first onboarding flow. Never throws or blocks if any
 * permission is denied.
 */
export function requestAllAppPermissions(): Promise<void> {
  if (prefs.permsRequested()) return Promise.resolve();
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      // 1. Microphone (voice onboarding, Ask Janani, SOS)
      await requestRecordingPermissionsAsync().catch((e) => logger.warn('app', 'mic perm failed', { error: String(e) }));

      // 2. Location (language suggestion, village, nearby ASHA, SOS)
      await Location.requestForegroundPermissionsAsync().catch((e) => logger.warn('app', 'location perm failed', { error: String(e) }));

      // 3. Notifications (check-up reminders, ASHA alerts)
      await Notifications.requestPermissionsAsync().catch((e) => logger.warn('app', 'notif perm failed', { error: String(e) }));

      // 4. Camera (MCP card & report photos on physical devices)
      if (Device.isDevice) {
        await ImagePicker.requestCameraPermissionsAsync().catch((e) => logger.warn('app', 'camera perm failed', { error: String(e) }));
      }

      // 5. Android telephony & SIM phone-number hint (offline SOS SMS/108 call + auto phone fill)
      if (Platform.OS === 'android') {
        const phonePerm = Number(Platform.Version) >= 26
          ? PermissionsAndroid.PERMISSIONS.READ_PHONE_NUMBERS
          : PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE;
        await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.SEND_SMS,
          PermissionsAndroid.PERMISSIONS.CALL_PHONE,
          phonePerm,
        ]).catch((e) => logger.warn('app', 'android telephony perms failed', { error: String(e) }));
        prefs.setSosPermsAsked();
      }

      prefs.setPermsRequested();
      logger.info('app', 'startup permissions requested');
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}
