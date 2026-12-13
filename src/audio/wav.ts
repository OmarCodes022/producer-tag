/**
 * Minimal, dependency-free WAV (RIFF/WAVE) codec.
 *
 * Decodes integer PCM (8/16/24/32 bit) and 32/64 bit float, including
 * WAVE_FORMAT_EXTENSIBLE files, which covers what macOS `say`, Windows SAPI,
 * espeak-ng and pico2wave produce. Always encodes 16 bit PCM.
 */

export interface PcmAudio {
  sampleRate: number;
  /** Mono samples in the range [-1, 1]. */
  samples: Float32Array;
}

const FORMAT_PCM = 1;
const FORMAT_FLOAT = 3;
const FORMAT_EXTENSIBLE = 0xfffe;

export class WavError extends Error {}

export function isWav(buf: Uint8Array): boolean {
  return (
    buf.length >= 12 &&
    ascii(buf, 0, 4) === 'RIFF' &&
    ascii(buf, 8, 4) === 'WAVE'
  );
}

function ascii(buf: Uint8Array, offset: number, length: number): string {
  let s = '';
  for (let i = 0; i < length; i++) s += String.fromCharCode(buf[offset + i]);
  return s;
}

/** Decodes a WAV buffer and downmixes it to mono. */
export function decodeWav(buf: Uint8Array): PcmAudio {
  if (!isWav(buf)) throw new WavError('not a RIFF/WAVE file');
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  let format = -1;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataLength = 0;

  let pos = 12;
  while (pos + 8 <= buf.length) {
    const id = ascii(buf, pos, 4);
    let size = view.getUint32(pos + 4, true);
    const body = pos + 8;
    if (id === 'fmt ') {
      format = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      bitsPerSample = view.getUint16(body + 14, true);
      if (format === FORMAT_EXTENSIBLE && size >= 40) {
        // First two bytes of the SubFormat GUID carry the real format tag.
        format = view.getUint16(body + 24, true);
      }
    } else if (id === 'data') {
      dataOffset = body;
      // Streaming writers (some TTS engines) leave the size as 0 or 0xFFFFFFFF.
      if (size === 0 || size === 0xffffffff || body + size > buf.length) {
        size = buf.length - body;
      }
      dataLength = size;
      break;
    }
    pos = body + size + (size % 2);
  }

  if (format < 0) throw new WavError('missing fmt chunk');
  if (dataOffset < 0) throw new WavError('missing data chunk');
  if (channels < 1) throw new WavError('invalid channel count');
  if (sampleRate < 1) throw new WavError('invalid sample rate');

  const read = sampleReader(view, format, bitsPerSample);
  const bytesPerSample = bitsPerSample / 8;
  const frameSize = bytesPerSample * channels;
  const frames = Math.floor(dataLength / frameSize);
  const samples = new Float32Array(frames);

  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const frameOffset = dataOffset + f * frameSize;
    for (let c = 0; c < channels; c++) {
      sum += read(frameOffset + c * bytesPerSample);
    }
    samples[f] = sum / channels;
  }
  return { sampleRate, samples };
}

function sampleReader(
  view: DataView,
  format: number,
  bits: number,
): (offset: number) => number {
  if (format === FORMAT_PCM) {
    switch (bits) {
      case 8:
        return (o) => (view.getUint8(o) - 128) / 128;
      case 16:
        return (o) => view.getInt16(o, true) / 32768;
      case 24:
        return (o) => {
          const v =
            view.getUint8(o) |
            (view.getUint8(o + 1) << 8) |
            (view.getInt8(o + 2) << 16);
          return v / 8388608;
        };
      case 32:
        return (o) => view.getInt32(o, true) / 2147483648;
    }
  } else if (format === FORMAT_FLOAT) {
    if (bits === 32) return (o) => view.getFloat32(o, true);
    if (bits === 64) return (o) => view.getFloat64(o, true);
  }
  throw new WavError(`unsupported WAV encoding (format ${format}, ${bits} bit)`);
}

/** Encodes mono float samples as a 16 bit PCM WAV file. */
export function encodeWav(audio: PcmAudio): Buffer {
  const { samples, sampleRate } = audio;
  const dataLength = samples.length * 2;
  const buf = Buffer.alloc(44 + dataLength);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataLength, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(FORMAT_PCM, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataLength, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s < 0 ? s * 32768 : s * 32767), 44 + i * 2);
  }
  return buf;
}
