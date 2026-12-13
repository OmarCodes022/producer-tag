import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { peak } from '../src/audio/dsp';
import { applyVolumeWav, isStyle, renderTag, renderTagWav, STYLES, volumeToGain } from '../src/audio/render';
import { BUNDLED_TAGS, boom808, SAMPLE_RATE } from '../src/audio/synth';
import { decodeWav, encodeWav } from '../src/audio/wav';
import { allFinite, fakeVoice, rms } from './helpers';

for (const style of STYLES) {
  test(`style "${style}" renders a clean, normalized 44.1 kHz tag`, () => {
    const out = renderTag(fakeVoice(), { style, boomVolume: 0.7 });
    assert.equal(out.sampleRate, SAMPLE_RATE);
    assert.ok(out.samples.length > SAMPLE_RATE * 0.5);
    assert.ok(allFinite(out.samples));
    assert.ok(peak(out.samples) <= 1);
    assert.ok(peak(out.samples) > 0.8);
  });
}

test('metro is longer than chop (pitched down vs sped up)', () => {
  const metro = renderTag(fakeVoice(), { style: 'metro', boomVolume: 0 });
  const chop = renderTag(fakeVoice(), { style: 'chop', boomVolume: 0 });
  assert.ok(metro.samples.length > chop.samples.length);
});

test('boomVolume 0 drops the 808 layer', () => {
  const voice = fakeVoice();
  const withBoom = renderTag(voice, { style: 'clean', boomVolume: 1 });
  const without = renderTag(voice, { style: 'clean', boomVolume: 0 });
  assert.ok(withBoom.samples.length >= SAMPLE_RATE * 0.9);
  assert.notDeepEqual(withBoom.samples.slice(0, 1000), without.samples.slice(0, 1000));
});

test('silent TTS output is rejected', () => {
  assert.throws(() => renderTag({ sampleRate: 22050, samples: new Float32Array(22050) }, { style: 'metro', boomVolume: 1 }), /silence/);
});

test('renderTagWav works on real WAV bytes', () => {
  const v = fakeVoice();
  const out = decodeWav(renderTagWav(encodeWav(v), { style: 'khaled', boomVolume: 0.5 }));
  assert.equal(out.sampleRate, SAMPLE_RATE);
  assert.ok(rms(out.samples) > 0.05);
});

test('volume curve and applyVolumeWav', () => {
  assert.equal(volumeToGain(100), 1);
  assert.equal(volumeToGain(0), 0);
  assert.equal(volumeToGain(50), 0.25);
  assert.equal(volumeToGain(150), 1);
  const wav = encodeWav({ sampleRate: 8000, samples: new Float32Array([0.8, -0.8]) });
  const half = decodeWav(applyVolumeWav(wav, 50)).samples;
  assert.ok(Math.abs(half[0] - 0.2) < 1e-3);
});

test('isStyle guards style names', () => {
  assert.ok(isStyle('metro'));
  assert.ok(!isStyle('trap'));
  assert.ok(!isStyle(3));
});

test('808 boom is a decaying low sweep', () => {
  const b = boom808({ seconds: 0.5 });
  assert.equal(b.length, SAMPLE_RATE / 2);
  assert.ok(rms(b.slice(0, 4410)) > rms(b.slice(-4410)));
});

test('bundled tag assets exist, decode and match their synth names', () => {
  const dir = path.resolve(__dirname, '..', '..', 'media', 'tags');
  for (const name of Object.keys(BUNDLED_TAGS)) {
    const audio = decodeWav(fs.readFileSync(path.join(dir, `${name}.wav`)));
    assert.equal(audio.sampleRate, SAMPLE_RATE, name);
    assert.ok(audio.samples.length > SAMPLE_RATE * 0.5, name);
    assert.ok(peak(audio.samples) > 0.8, name);
  }
});
