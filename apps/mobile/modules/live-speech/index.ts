import { requireOptionalNativeModule } from 'expo';

type Sub = { remove(): void };
type LiveSpeechNative = {
  start(locale: string): Promise<boolean>;
  stop(): Promise<void>;
  cancel(): Promise<void>;
  addListener(event: 'onPartial', cb: (e: { text: string }) => void): Sub;
  addListener(event: 'onResult', cb: (e: { text: string }) => void): Sub;
  addListener(event: 'onVolume', cb: (e: { db: number }) => void): Sub;
  addListener(event: 'onError', cb: (e: { code: number }) => void): Sub;
};

const native = requireOptionalNativeModule<LiveSpeechNative>('LiveSpeech');

export const hasLiveSpeech = !!native;
export const LiveSpeech = native;
