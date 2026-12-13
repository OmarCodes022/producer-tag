import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeWav, encodeWav, isWav, WavError } from '../src/audio/wav';

function header(opts: { format: number; channels: number; rate: number; bits: number; data: Buffer; extensible?: boolean }): Buffer {
  const fmtSize = opts.extensible ? 40 : 16;
  const buf = Buffer.alloc(12 + 8 + fmtSize + 8 + opts.data.length);
  let o = 0;
  buf.write('RIFF', o); o += 4;
  buf.writeUInt32LE(buf.length - 8, o); o += 4;
  buf.write('WAVE', o); o += 4;
  buf.write('fmt ', o); o += 4;
  buf.writeUInt32LE(fmtSize, o); o += 4;
  buf.writeUInt16LE(opts.extensible ? 0xfffe : opts.format, o); o += 2;
  buf.writeUInt16LE(opts.channels, o); o += 2;
  buf.writeUInt32LE(opts.rate, o); o += 4;
  buf.writeUInt32LE((opts.rate * opts.channels * opts.bits) / 8, o); o += 4;
  buf.writeUInt16LE((opts.channels * opts.bits) / 8, o); o += 2;
  buf.writeUInt16LE(opts.bits, o); o += 2;
  if (opts.extensible) {
    buf.writeUInt16LE(22, o); o += 2; // cbSize
    buf.writeUInt16LE(opts.bits, o); o += 2; // valid bits
    buf.writeUInt32LE(0, o); o += 4; // channel mask
    buf.writeUInt16LE(opts.format, o); o += 16; // SubFormat GUID (first 2 bytes)
  }
  buf.write('data', o); o += 4;
  buf.writeUInt32LE(opts.data.length, o); o += 4;
  opts.data.copy(buf, o);
  return buf;
}

test('encode then decode round-trips 16 bit mono', () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1, -1, 0.25]);
  const wav = encodeWav({ sampleRate: 44100, samples });
  assert.ok(isWav(wav));
  assert.equal(wav.length, 44 + samples.length * 2);
  const back = decodeWav(wav);
  assert.equal(back.sampleRate, 44100);
  assert.equal(back.samples.length, samples.length);
  for (let i = 0; i < samples.length; i++) assert.ok(Math.abs(back.samples[i] - samples[i]) < 1e-4);
});

test('clamps out of range samples when encoding', () => {
  const back = decodeWav(encodeWav({ sampleRate: 8000, samples: new Float32Array([2, -2]) }));
  assert.ok(back.samples[0] <= 1 && back.samples[0] > 0.999);
  assert.equal(back.samples[1], -1);
});

test('downmixes stereo 16 bit to mono', () => {
  const data = Buffer.alloc(8);
  data.writeInt16LE(16384, 0); data.writeInt16LE(0, 2);
  data.writeInt16LE(-16384, 4); data.writeInt16LE(-16384, 6);
  const out = decodeWav(header({ format: 1, channels: 2, rate: 22050, bits: 16, data }));
  assert.equal(out.samples.length, 2);
  assert.equal(out.samples[0], 0.25);
  assert.equal(out.samples[1], -0.5);
});

test('decodes 8 bit, 24 bit and float32, including WAVE_FORMAT_EXTENSIBLE', () => {
  const d8 = Buffer.from([128, 255, 0]);
  assert.deepEqual(Array.from(decodeWav(header({ format: 1, channels: 1, rate: 8000, bits: 8, data: d8 })).samples), [0, 127 / 128, -1]);

  const d24 = Buffer.from([0x00, 0x00, 0x40, 0x00, 0x00, 0xc0]);
  assert.deepEqual(Array.from(decodeWav(header({ format: 1, channels: 1, rate: 8000, bits: 24, data: d24 })).samples), [0.5, -0.5]);

  const f32 = Buffer.alloc(8);
  f32.writeFloatLE(0.75, 0); f32.writeFloatLE(-0.125, 4);
  const ext = decodeWav(header({ format: 3, channels: 1, rate: 16000, bits: 32, data: f32, extensible: true }));
  assert.equal(ext.sampleRate, 16000);
  assert.deepEqual(Array.from(ext.samples), [0.75, -0.125]);
});

test('tolerates streaming writers that leave the data size as 0', () => {
  const data = Buffer.alloc(4);
  data.writeInt16LE(8192, 0); data.writeInt16LE(-8192, 2);
  const wav = header({ format: 1, channels: 1, rate: 22050, bits: 16, data });
  wav.writeUInt32LE(0, 40);
  assert.equal(decodeWav(wav).samples.length, 2);
});

test('rejects garbage and unsupported encodings', () => {
  assert.throws(() => decodeWav(Buffer.from('ID3 this is an mp3')), WavError);
  assert.equal(isWav(Buffer.from('RIFF')), false);
  assert.throws(() => decodeWav(header({ format: 2, channels: 1, rate: 8000, bits: 4, data: Buffer.alloc(4) })), /unsupported/);
});
