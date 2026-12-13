import { PcmAudio } from '../src/audio/wav';

/** A crude "voice": a 150 Hz buzz with formant-ish overtones and an envelope. */
export function fakeVoice(seconds = 0.8, sampleRate = 22050): PcmAudio {
  const n = Math.round(seconds * sampleRate);
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const env = Math.sin((Math.PI * i) / n);
    samples[i] =
      env * (0.5 * Math.sin(2 * Math.PI * 150 * t) + 0.25 * Math.sin(2 * Math.PI * 700 * t) + 0.1 * Math.sin(2 * Math.PI * 2400 * t));
  }
  // Leading and trailing silence, like real TTS output.
  const padded = new Float32Array(n + 2000);
  padded.set(samples, 1000);
  return { sampleRate, samples: padded };
}

export function allFinite(a: Float32Array): boolean {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
  return true;
}

export function rms(a: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, a.length));
}
