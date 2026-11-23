import {
  bytesToBase64,
  chunksToWavBase64,
  concatInt16,
  downmixToMono,
  encodeWav,
  resample,
} from '../wav';

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.slice(start, start + length));

describe('encodeWav', () => {
  const samples = new Int16Array([0, 1000, -1000, 32767, -32768]);
  const wav = encodeWav(samples, 16000);
  const view = new DataView(wav.buffer);

  it('writes a 44-byte PCM mono 16-bit header', () => {
    expect(wav.length).toBe(44 + samples.length * 2);
    expect(ascii(wav, 0, 4)).toBe('RIFF');
    expect(ascii(wav, 8, 4)).toBe('WAVE');
    expect(ascii(wav, 12, 4)).toBe('fmt ');
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(28, true)).toBe(32000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(wav, 36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(samples.length * 2);
    expect(view.getUint32(4, true)).toBe(wav.length - 8);
  });

  it('stores samples little-endian', () => {
    expect(view.getInt16(44 + 2, true)).toBe(1000);
    expect(view.getInt16(44 + 8, true)).toBe(-32768);
  });
});

describe('resample', () => {
  it('keeps length proportional to the rate', () => {
    expect(resample(new Int16Array(48000), 48000, 16000)).toHaveLength(16000);
    expect(resample(new Int16Array(22050), 44100, 16000)).toHaveLength(8000);
  });

  it('returns the input when rates match', () => {
    const input = new Int16Array([1, 2, 3]);
    expect(resample(input, 16000, 16000)).toBe(input);
  });

  it('interpolates between samples', () => {
    expect(Array.from(resample(new Int16Array([0, 100]), 1, 2))).toEqual([0, 50, 100, 100]);
  });
});

describe('downmixToMono and concatInt16', () => {
  it('averages interleaved channels', () => {
    expect(Array.from(downmixToMono(new Int16Array([10, 20, -4, 4]), 2))).toEqual([15, 0]);
  });

  it('joins chunks in order', () => {
    const joined = concatInt16([new Int16Array([1, 2]), new Int16Array([3])]);
    expect(Array.from(joined)).toEqual([1, 2, 3]);
  });
});

describe('bytesToBase64', () => {
  it('encodes with and without padding (RFC 4648 vectors)', () => {
    const vectors: [string, string][] = [
      ['', ''],
      ['f', 'Zg=='],
      ['fo', 'Zm8='],
      ['foo', 'Zm9v'],
      ['foob', 'Zm9vYg=='],
      ['foobar', 'Zm9vYmFy'],
    ];
    for (const [text, expected] of vectors) {
      expect(bytesToBase64(new TextEncoder().encode(text))).toBe(expected);
    }
  });
});

describe('chunksToWavBase64', () => {
  it('produces a 16 kHz mono WAV from 48 kHz stereo input', () => {
    const oneSecondStereo48k = new Int16Array(48000 * 2);
    const base64 = chunksToWavBase64([oneSecondStereo48k], 48000, 2);
    const expected = bytesToBase64(encodeWav(new Int16Array(16000), 16000));
    expect(base64).toBe(expected);
  });
});
