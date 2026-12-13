import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compress, dbToGain, echo, fade, gain, lowShelf, mix, normalize, peak, resample, reverb, softClip, trimSilence, varispeed,
} from '../src/audio/dsp';
import { allFinite, rms } from './helpers';

const sine = (freq: number, seconds: number, sr = 44100, amp = 0.5) =>
  Float32Array.from({ length: Math.round(seconds * sr) }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / sr));

test('dbToGain and normalize hit the target peak', () => {
  assert.ok(Math.abs(dbToGain(-6) - 0.501) < 0.001);
  const n = normalize(sine(440, 0.1, 44100, 0.1), -3);
  assert.ok(Math.abs(peak(n) - dbToGain(-3)) < 1e-6);
  assert.equal(peak(normalize(new Float32Array(10))), 0);
});

test('resample changes length by the rate ratio', () => {
  assert.equal(resample(new Float32Array(22050), 22050, 44100).length, 44100);
  assert.equal(resample(new Float32Array(48000), 48000, 44100).length, 44100);
  const same = new Float32Array([1, 2, 3]);
  const copy = resample(same, 100, 100);
  assert.deepEqual(copy, same);
  assert.notEqual(copy, same);
});

test('varispeed down makes it longer, up makes it shorter', () => {
  const s = sine(200, 1);
  assert.ok(varispeed(s, -12).length > s.length * 1.9);
  assert.ok(varispeed(s, 12).length < s.length * 0.55);
});

test('low shelf boosts lows but leaves highs alone', () => {
  const low = rms(lowShelf(sine(60, 0.5), 44100, 200, 6));
  const high = rms(lowShelf(sine(5000, 0.5), 44100, 200, 6));
  assert.ok(low > rms(sine(60, 0.5)) * 1.7);
  assert.ok(Math.abs(high - rms(sine(5000, 0.5))) < 0.02);
});

test('compressor reduces dynamic range', () => {
  const loud = sine(300, 0.5, 44100, 0.9);
  const out = compress(loud, 44100, { thresholdDb: -20, ratio: 8, attackMs: 1, releaseMs: 50, makeupDb: 0 });
  assert.ok(rms(out) < rms(loud) * 0.5);
  assert.ok(allFinite(out));
});

test('echo and reverb add a stable tail', () => {
  const s = sine(300, 0.2);
  const e = echo(s, 44100, { delayMs: 100, feedback: 0.5, mix: 0.5, repeats: 2 });
  assert.equal(e.length, s.length + 2 * 4410);
  const r = reverb(s, 44100, { roomSize: 1, damping: 0, wet: 1, tailSeconds: 2 });
  assert.equal(r.length, s.length + 88200);
  assert.ok(allFinite(r));
  assert.ok(peak(r) < 5, 'reverb must not blow up even at max room size');
  assert.ok(rms(r.slice(s.length, s.length + 4410)) > 0, 'tail is audible');
});

test('mix respects gains and offsets', () => {
  const out = mix([
    { samples: new Float32Array([1, 1]) },
    { samples: new Float32Array([1, 1]), gain: 0.5, offset: 1 },
  ]);
  assert.deepEqual(Array.from(out), [1, 1.5, 0.5]);
});

test('fade, trimSilence, softClip, gain', () => {
  const f = fade(new Float32Array(20).fill(1), 5, 5);
  assert.equal(f[0], 0);
  assert.equal(f[19], 0);
  assert.equal(f[10], 1);
  assert.ok(f[2] > 0 && f[2] < 1);
  assert.deepEqual(Array.from(trimSilence(new Float32Array([0, 0, 0.5, 0, 0.5, 0]))), [0.5, 0, 0.5]);
  assert.equal(trimSilence(new Float32Array(5)).length, 0);
  assert.ok(peak(softClip(new Float32Array([10, -10]))) <= 1);
  assert.deepEqual(Array.from(gain(new Float32Array([0.5]), 2)), [1]);
});
