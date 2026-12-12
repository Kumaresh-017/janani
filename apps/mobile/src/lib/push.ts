import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { requireOptionalNativeModule } from 'expo';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { api } from '@/lib/api';
import { logger } from '@/lib/log';

// Loaded only when the native module is in this build (dev builds made before M8 lack it).
type N = typeof import('expo-notifications');
const Notifications: N | null = requireOptionalNativeModule('ExpoPushTokenManager') ? (require('expo-notifications') as N) : null;
Notifications?.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/**
 * Push for both roles (M8): the 'sos' channel rings loudly on Android. A real device with an
 * EAS project id gets an Expo token, sent to POST /devices. The iOS simulator has no token:
 * the ASHA there polls Today, and `npm run push:sim` shows a test alert.
 */
export async function registerPush(): Promise<string | null> {
  if (!Notifications) { logger.warn('push', 'not in this build'); return null; }
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('sos', { name: 'SOS', importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 500, 300, 500], bypassDnd: true });
      await Notifications.setNotificationChannelAsync('default', { name: 'Janani', importance: Notifications.AndroidImportance.DEFAULT });
    }
    if (!Device.isDevice) return null;
    const perm = await Notifications.getPermissionsAsync();
    const granted = perm.granted || (await Notifications.requestPermissionsAsync()).granted;
    if (!granted) return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
    if (!projectId) { logger.warn('push', 'no EAS project id'); return null; }
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.registerDevice(data, Platform.OS);
    logger.info('push', 'registered');
    return data;
  } catch (e) {
    logger.warn('push', 'register failed', { error: String(e) });
    return null;
  }
}

/** Tapping a notification opens the right screen. */
export function listenForTaps(): () => void {
  if (!Notifications) return () => {};
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const d = r.notification.request.content.data as { kind?: string; motherId?: string; sosId?: string };
    if (d.kind === 'sos' && d.sosId) router.push({ pathname: '/asha-sos', params: { id: d.sosId } });
    else if (d.kind === 'chat' && d.motherId) router.push({ pathname: '/chat', params: { motherId: d.motherId } });
    else if (d.motherId) router.push({ pathname: '/asha-mother', params: { id: d.motherId } });
  });
  return () => sub.remove();
}
