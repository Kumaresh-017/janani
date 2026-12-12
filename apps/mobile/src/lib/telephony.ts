import * as Device from 'expo-device';
import { Linking, PermissionsAndroid, Platform } from 'react-native';

import Telephony from '../../modules/janani-telephony';
import { logger } from '@/lib/log';

/**
 * Phone calls and SIM SMS for SOS.
 * - Android: direct call and silent SMS through modules/janani-telephony (needs CALL_PHONE, SEND_SMS).
 * - iOS: the dialer (`tel:`) and a pre-filled Messages composer (`sms:`); iOS allows nothing else.
 * - Simulator / emulator without a SIM: nothing can happen, so the caller shows what WOULD happen.
 */
export type CallOutcome = 'called' | 'dialer' | 'simulated' | 'failed';
export type SmsOutcome = { how: 'sent' | 'composer' | 'simulated' | 'failed'; count: number };

const isSim = !Device.isDevice;

/** Ask for SEND_SMS and CALL_PHONE once, after consent (Home's first open). Android only. */
export async function askSosPermissions(): Promise<void> {
  if (Platform.OS !== 'android' || !Telephony) return;
  try {
    const r = await PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.SEND_SMS, PermissionsAndroid.PERMISSIONS.CALL_PHONE]);
    logger.info('sos', 'permissions', r);
  } catch (e) {
    logger.warn('sos', 'permission request failed', { error: String(e) });
  }
}

export async function call(number: string): Promise<CallOutcome> {
  if (isSim) return 'simulated';
  try {
    if (Platform.OS === 'android' && Telephony) return (await Telephony.call(number)) ? 'called' : 'dialer';
    await Linking.openURL(`tel:${number}`);
    return 'dialer';
  } catch (e) {
    logger.warn('sos', 'call failed', { error: String(e) });
    return 'failed';
  }
}

/** SMS from her own SIM: works with no internet at all. */
export async function simSms(to: string[], body: string): Promise<SmsOutcome> {
  const list = [...new Set(to.filter(Boolean))];
  if (!list.length) return { how: 'failed', count: 0 };
  if (isSim) return { how: 'simulated', count: list.length };
  try {
    if (Platform.OS === 'android' && Telephony) {
      if (!Telephony.canSendSms()) {
        const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.SEND_SMS);
        if (r !== PermissionsAndroid.RESULTS.GRANTED) return composer(list, body);
      }
      const n = await Telephony.sendSms(list, body);
      return { how: n > 0 ? 'sent' : 'failed', count: n };
    }
    return await composer(list, body);
  } catch (e) {
    logger.warn('sos', 'sim sms failed', { error: String(e) });
    return { how: 'failed', count: 0 };
  }
}

async function composer(to: string[], body: string): Promise<SmsOutcome> {
  // iOS: sms:/open?addresses=a,b&body=…  Android: smsto:a;b?body=…
  const url = Platform.OS === 'ios'
    ? `sms:/open?addresses=${to.join(',')}&body=${encodeURIComponent(body)}`
    : `smsto:${to.join(';')}?body=${encodeURIComponent(body)}`;
  await Linking.openURL(url);
  return { how: 'composer', count: to.length };
}
