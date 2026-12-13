/**
 * Small, pure DSP toolkit used to process the tag. Every function takes and
 * returns plain Float32Array mono buffers so it can be unit tested without
 * any audio hardware or external binaries (this replaces the old `sox`
 * dependency).
 */

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function peak(samples: Float32Array): number {
  let p = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > p) p = a;
  }
  return p;
}

export function gain(samples: Float32Array, factor: number): Float32Array {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * factor;
  return out;
}

/** Scales so the loudest sample sits at `targetDb` dBFS. Silence stays silent. */
export function normalize(samples: Float32Array, targetDb = -1): Float32Array {
  const p = peak(samples);
  if (p === 0) return new Float32Array(samples);
  return gain(samples, dbToGain(targetDb) / p);
}

/**
 * Linear interpolation resampler. Good enough for speech and for the
 * low-frequency 808 content we deal with.
 */
export function resample(
  samples: Float32Array,
  fromRate: number,
  toRate: number,
): Float32Array {
  if (fromRate === toRate) return new Float32Array(samples);
  const ratio = fromRate / toRate;
  const length = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const src = i * ratio;
    const i0 = Math.floor(src);
    const i1 = Math.min(i0 + 1, samples.length - 1);
    const frac = src - i0;
    const a = samples[Math.min(i0, samples.length - 1)] ?? 0;
    const b = samples[i1] ?? 0;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

/**
 * Tape-style varispeed: changes pitch and speed together, like slowing down
 * or speeding up a record. `semitones` < 0 is darker and slower.
 */
export function varispeed(samples: Float32Array, semitones: number): Float32Array {
  const speed = Math.pow(2, semitones / 12);
  // Playing back `speed` times faster is the same as resampling down.
  return resample(samples, Math.round(44100 * speed), 44100);
}

/** RBJ cookbook low shelf biquad. */
export function lowShelf(
  samples: Float32Array,
  sampleRate: number,
  freq: number,
  gainDb: number,
): Float32Array {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const S = 1;
  const alpha = (sin / 2) * Math.sqrt((A + 1 / A) * (1 / S - 1) + 2);
  const sqA = 2 * Math.sqrt(A) * alpha;

  const b0 = A * (A + 1 - (A - 1) * cos + sqA);
  const b1 = 2 * A * (A - 1 - (A + 1) * cos);
  const b2 = A * (A + 1 - (A - 1) * cos - sqA);
  const a0 = A + 1 + (A - 1) * cos + sqA;
  const a1 = -2 * (A - 1 + (A + 1) * cos);
  const a2 = A + 1 + (A - 1) * cos - sqA;

  return biquad(samples, b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
}

/** One-pole high pass, used to keep rumble out of noise sources. */
export function highPass(
  samples: Float32Array,
  sampleRate: number,
  freq: number,
): Float32Array {
  const rc = 1 / (2 * Math.PI * freq);
  const dt = 1 / sampleRate;
  const a = rc / (rc + dt);
  const out = new Float32Array(samples.length);
  let prevIn = 0;
  let prevOut = 0;
  for (let i = 0; i < samples.length; i++) {
    const y = a * (prevOut + samples[i] - prevIn);
    out[i] = y;
    prevIn = samples[i];
    prevOut = y;
  }
  return out;
}

function biquad(
  x: Float32Array,
  b0: number,
  b1: number,
  b2: number,
  a1: number,
  a2: number,
): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const out = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i];
    y2 = y1; y1 = out;
    y[i] = out;
  }
  return y;
}

/**
 * Feed-forward peak compressor with attack/release smoothing and makeup gain.
 */
export function compress(
  samples: Float32Array,
  sampleRate: number,
  opts: { thresholdDb: number; ratio: number; attackMs: number; releaseMs: number; makeupDb: number },
): Float32Array {
  const attack = Math.exp(-1 / ((opts.attackMs / 1000) * sampleRate));
  const release = Math.exp(-1 / ((opts.releaseMs / 1000) * sampleRate));
  const makeup = dbToGain(opts.makeupDb);
  const out = new Float32Array(samples.length);
  let env = 0;
  for (let i = 0; i < samples.length; i++) {
    const level = Math.abs(samples[i]);
    const coeff = level > env ? attack : release;
    env = coeff * env + (1 - coeff) * level;
    const envDb = 20 * Math.log10(env + 1e-9);
    const over = envDb - opts.thresholdDb;
    const reductionDb = over > 0 ? over - over / opts.ratio : 0;
    out[i] = samples[i] * dbToGain(-reductionDb) * makeup;
  }
  return out;
}

/** Single tap feedback delay (slapback / echo). Output is extended by the tail. */
export function echo(
  samples: Float32Array,
  sampleRate: number,
  opts: { delayMs: number; feedback: number; mix: number; repeats?: number },
): Float32Array {
  const delay = Math.max(1, Math.round((opts.delayMs / 1000) * sampleRate));
  const repeats = opts.repeats ?? 4;
  const out = new Float32Array(samples.length + delay * repeats);
  out.set(samples);
  let level = opts.mix;
  for (let r = 1; r <= repeats; r++) {
    const offset = delay * r;
    for (let i = 0; i < samples.length; i++) out[i + offset] += samples[i] * level;
    level *= opts.feedback;
  }
  return out;
}

/**
 * Schroeder style reverb (4 parallel damped combs into 2 series allpasses,
 * the classic Freeverb topology, mono). `roomSize` and `wet` are 0..1.
 */
export function reverb(
  samples: Float32Array,
  sampleRate: number,
  opts: { roomSize: number; damping: number; wet: number; tailSeconds?: number },
): Float32Array {
  const scale = sampleRate / 44100;
  const combTunings = [1116, 1188, 1277, 1356].map((t) => Math.round(t * scale));
  const allpassTunings = [556, 441].map((t) => Math.round(t * scale));
  const feedback = 0.7 + 0.28 * clamp01(opts.roomSize);
  const damp = clamp01(opts.damping) * 0.4;
  const tail = Math.round((opts.tailSeconds ?? 1.2) * sampleRate);

  const length = samples.length + tail;
  const input = new Float32Array(length);
  input.set(samples);
  const wetBuf = new Float32Array(length);

  for (const tuning of combTunings) {
    const buffer = new Float32Array(tuning);
    let idx = 0;
    let filterStore = 0;
    for (let i = 0; i < length; i++) {
      const outSample = buffer[idx];
      filterStore = outSample * (1 - damp) + filterStore * damp;
      buffer[idx] = input[i] * 0.015 + filterStore * feedback;
      wetBuf[i] += outSample;
      idx = (idx + 1) % tuning;
    }
  }

  let current = wetBuf;
  for (const tuning of allpassTunings) {
    const buffer = new Float32Array(tuning);
    const next = new Float32Array(length);
    let idx = 0;
    for (let i = 0; i < length; i++) {
      const bufOut = buffer[idx];
      next[i] = -current[i] + bufOut;
      buffer[idx] = current[i] + bufOut * 0.5;
      idx = (idx + 1) % tuning;
    }
    current = next;
  }

  const wet = clamp01(opts.wet);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = input[i] * (1 - wet * 0.5) + current[i] * wet * 3;
  }
  return out;
}

/** Sums buffers, each with its own gain and start offset (in samples). */
export function mix(
  tracks: Array<{ samples: Float32Array; gain?: number; offset?: number }>,
): Float32Array {
  let length = 0;
  for (const t of tracks) length = Math.max(length, (t.offset ?? 0) + t.samples.length);
  const out = new Float32Array(length);
  for (const t of tracks) {
    const g = t.gain ?? 1;
    const off = t.offset ?? 0;
    for (let i = 0; i < t.samples.length; i++) out[off + i] += t.samples[i] * g;
  }
  return out;
}

/** Linear fade in / fade out, in samples. */
export function fade(samples: Float32Array, fadeIn: number, fadeOut: number): Float32Array {
  const out = new Float32Array(samples);
  const n = out.length;
  for (let i = 0; i < Math.min(fadeIn, n); i++) out[i] *= i / fadeIn;
  for (let i = 0; i < Math.min(fadeOut, n); i++) out[n - 1 - i] *= i / fadeOut;
  return out;
}

/** Drops leading and trailing samples quieter than `thresholdDb`. */
export function trimSilence(samples: Float32Array, thresholdDb = -50): Float32Array {
  const t = dbToGain(thresholdDb);
  let start = 0;
  let end = samples.length;
  while (start < end && Math.abs(samples[start]) < t) start++;
  while (end > start && Math.abs(samples[end - 1]) < t) end--;
  return samples.slice(start, end);
}

/** Soft clipper so stacked effects never produce harsh digital clipping. */
export function softClip(samples: Float32Array): Float32Array {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = Math.tanh(samples[i]);
  return out;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
