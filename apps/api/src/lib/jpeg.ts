/**
 * Remove metadata segments from a JPEG without re-encoding it.
 *
 * Phone photos carry EXIF (APP1) with the exact GPS position, plus XMP (also APP1) and IPTC (APP13).
 * A mother's card photo must not reveal where she lives, so every APPn segment goes except
 * APP0 (JFIF header), APP2 (ICC colour profile) and APP14 (Adobe colour transform, needed to decode
 * some files correctly). Comments (COM) go too. Image data from the first SOS marker on is copied as is.
 *
 * Returns null when the buffer is not a well-formed JPEG header, so the caller can refuse it.
 */
const KEEP_APP = new Set([0xe0, 0xe2, 0xee]);
const SOS = 0xda;
const COM = 0xfe;

export function stripJpegMetadata(buf: Buffer): Buffer | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const keep: Buffer[] = [buf.subarray(0, 2)];
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) return null;
    // Markers may be padded with extra 0xFF bytes.
    let j = i + 1;
    while (j < buf.length && buf[j] === 0xff) j++;
    if (j >= buf.length) return null;
    const marker = buf[j]!;
    if (marker === SOS) { keep.push(buf.subarray(i)); return Buffer.concat(keep); }
    // Standalone markers (RSTn, TEM) have no length field; they should not appear before SOS but are harmless.
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { keep.push(buf.subarray(i, j + 1)); i = j + 1; continue; }
    if (marker === 0xd9) return null; // EOI before any image data
    if (j + 2 >= buf.length) return null;
    const len = buf.readUInt16BE(j + 1);
    const end = j + 1 + len;
    if (len < 2 || end > buf.length) return null;
    const isApp = marker >= 0xe0 && marker <= 0xef;
    const drop = (isApp && !KEEP_APP.has(marker)) || marker === COM;
    if (!drop) keep.push(buf.subarray(i, end));
    i = end;
  }
  return null; // no SOS: not a usable image
}
