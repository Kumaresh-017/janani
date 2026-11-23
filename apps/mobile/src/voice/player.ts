import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { File, Paths } from 'expo-file-system';

/** Play base64 WAV audio (from the tts function); resolves when playback ends. */
export async function playBase64Wav(audioBase64: string): Promise<void> {
  const file = new File(Paths.cache, `tts-${Date.now()}.wav`);
  await file.write(audioBase64, { encoding: 'base64' });
  // Leave recording mode so iOS routes audio to the loudspeaker.
  await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
  const player = createAudioPlayer(file.uri);
  try {
    await new Promise<void>((resolve) => {
      const subscription = player.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) {
          subscription.remove();
          resolve();
        }
      });
      player.play();
    });
  } finally {
    player.remove();
    try {
      file.delete();
    } catch {
      // Cache cleanup is best effort.
    }
  }
}
