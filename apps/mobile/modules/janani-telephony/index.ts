import { requireOptionalNativeModule } from 'expo';

/** Android only (see android/…/JananiTelephonyModule.kt). Null on iOS, web and old dev builds. */
type JananiTelephony = {
  hasTelephony(): boolean;
  canSendSms(): boolean;
  canCall(): boolean;
  sendSms(to: string[], body: string): Promise<number>;
  call(number: string): Promise<boolean>;
};

export default requireOptionalNativeModule<JananiTelephony>('JananiTelephony');
