/**
 * Synthesizers for the 808 layer and the bundled tags. Deterministic (seeded
 * noise) so the generated assets are reproducible.
 */
import { fade, highPass, mix, normalize, reverb } from './dsp';

export const SAMPLE_RATE = 44100;

/** Mulberry32: tiny seeded PRNG returning values in [-1, 1). */
export function noiseSource(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/**
 * Classic 808 kick/sub: a sine sweeping from `startHz` down to `endHz` with an
 * exponential decay and a short transient click. Mirrors the old
 * `sox synth 0.55 sine 55:30` boom, but richer.
 */
export function boom808(opts: {
  seconds?: number;
  startHz?: number;
  endHz?: number;
  sampleRate?: number;
} = {}): Float32Array {
  const sr = opts.sampleRate ?? SAMPLE_RATE;
  const seconds = opts.seconds ?? 0.9;
  const f0 = opts.startHz ?? 110;
  const f1 = opts.endHz ?? 38;
  const n = Math.round(seconds * sr);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    // Fast pitch drop in the first ~60 ms, then settle on the sub note.
    const freq = f1 + (f0 - f1) * Math.exp(-t / 0.04);
    phase += (2 * Math.PI * freq) / sr;
    const amp = Math.exp(-t / (seconds * 0.45));
    // A touch of saturation gives the sub some harmonics on small speakers.
    out[i] = Math.tanh(Math.sin(phase) * 1.6) * amp;
  }
  return fade(out, Math.round(0.002 * sr), Math.round(0.05 * sr));
}

/** Closed hi-hat: high passed noise burst. */
export function hiHat(seed: number, seconds = 0.05, sampleRate = SAMPLE_RATE): Float32Array {
  const rnd = noiseSource(seed);
  const n = Math.round(seconds * sampleRate);
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) raw[i] = rnd() * Math.exp(-(i / sampleRate) / (seconds * 0.3));
  return highPass(highPass(raw, sampleRate, 6000), sampleRate, 6000);
}

/** Bundled tag: a single deep 808 drop with a little room. */
export function tag808(): Float32Array {
  const boom = boom808({ seconds: 1.1, startHz: 130, endHz: 36 });
  return finish(reverb(boom, SAMPLE_RATE, { roomSize: 0.4, damping: 0.6, wet: 0.15, tailSeconds: 0.3 }));
}

/** Bundled tag: a trap-style accelerating hi-hat roll that lands on an 808. */
export function tagHats(): Float32Array {
  const sr = SAMPLE_RATE;
  const tracks: Array<{ samples: Float32Array; gain?: number; offset?: number }> = [];
  // 8th notes, then 16ths, then a 32nd triplet roll (140 BPM-ish).
  const beat = 60 / 140;
  const hits: number[] = [];
  let t = 0;
  for (let i = 0; i < 2; i++) { hits.push(t); t += beat / 2; }
  for (let i = 0; i < 4; i++) { hits.push(t); t += beat / 4; }
  for (let i = 0; i < 6; i++) { hits.push(t); t += beat / 12; }
  hits.forEach((time, i) => {
    tracks.push({
      samples: hiHat(1000 + i),
      gain: 0.35 + 0.35 * (i / hits.length),
      offset: Math.round(time * sr),
    });
  });
  tracks.push({ samples: boom808({ seconds: 1.0 }), gain: 1, offset: Math.round(t * sr) });
  return finish(mix(tracks));
}

/** Bundled tag: filtered white noise riser that drops into an 808. */
export function tagRiser(): Float32Array {
  const sr = SAMPLE_RATE;
  const riseSeconds = 0.9;
  const n = Math.round(riseSeconds * sr);
  const rnd = noiseSource(42);
  const noise = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i / n;
    noise[i] = rnd() * p * p;
  }
  const riser = highPass(noise, sr, 1500);
  return finish(
    mix([
      { samples: riser, gain: 0.5 },
      { samples: boom808({ seconds: 1.1, startHz: 150, endHz: 36 }), gain: 1, offset: n },
    ]),
  );
}

function finish(samples: Float32Array): Float32Array {
  return normalize(fade(samples, 32, Math.round(0.02 * SAMPLE_RATE)), -1);
}

export const BUNDLED_TAGS = {
  '808': tag808,
  hats: tagHats,
  riser: tagRiser,
} as const;

export type BundledTagName = keyof typeof BUNDLED_TAGS;
