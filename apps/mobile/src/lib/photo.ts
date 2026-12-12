import * as Device from 'expo-device';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/**
 * A fresh JPEG of a photo, at most 1600 px wide. Re-encoding drops all metadata: phone photos
 * carry EXIF with the exact GPS position of her home (expo-image-picker's `exif: false` only
 * hides it from JS; it stays in the file). It also cuts a 3–4 MB photo to a few hundred KB.
 * The server strips metadata again before storing (apps/api/src/lib/jpeg.ts).
 */
export async function cleanPhoto(uri: string, width: number): Promise<string> {
  const ctx = ImageManipulator.manipulate(uri);
  if (width > 1600) ctx.resize({ width: 1600 });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.7 });
  return out.uri;
}

/** Camera on a phone; the photo library on the simulator (it has no camera). Null if she cancels or says no. */
export async function takePhoto(): Promise<{ uri: string; preview: string } | null> {
  const useCamera = Device.isDevice;
  const perm = useCamera ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true };
  if (!perm.granted) return null;
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6, allowsEditing: false, exif: false };
  const r = useCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  const a = r.canceled ? null : r.assets[0];
  if (!a) return null;
  return { uri: await cleanPhoto(a.uri, a.width), preview: a.uri };
}
