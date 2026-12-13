/**
 * The render pipeline: raw TTS vocal -> style effect chain -> 808 layer ->
 * normalized tag. Pure: WAV bytes in, WAV bytes out.
 */
import {
  compress,
  echo,
  gain,
  lowShelf,
  mix,
  normalize,
  resample,
  reverb,
  softClip,
  trimSilence,
  varispeed,
} from './dsp';
import { boom808, SAMPLE_RATE } from './synth';
import { decodeWav, encodeWav, PcmAudio } from './wav';

export const STYLES = ['metro', 'chop', 'khaled', 'clean'] as const;
export type Style = (typeof STYLES)[number];

export const STYLE_DESCRIPTIONS: Record<Style, string> = {
  metro: 'dark, pitched down, big reverb',
  chop: 'chipmunk / drill, sped up',
  khaled: 'hype, compressed, loud',
  clean: 'no vocal effects',
};

/** Bump when the pipeline changes so cached renders are invalidated. */
export const RENDER_VERSION = 1;

export function isStyle(v: unknown): v is Style {
  return typeof v === 'string' && (STYLES as readonly string[]).includes(v);
}

/** Applies a style's effect chain to a mono vocal at SAMPLE_RATE. */
export function applyStyle(vocal: Float32Array, style: Style): Float32Array {
  const sr = SAMPLE_RATE;
  switch (style) {
    case 'metro': {
      let v = varispeed(vocal, -3.5);
      v = lowShelf(v, sr, 200, 5);
      v = echo(v, sr, { delayMs: 80, feedback: 0.3, mix: 0.35, repeats: 3 });
      v = reverb(v, sr, { roomSize: 0.85, damping: 0.5, wet: 0.45, tailSeconds: 1.4 });
      return v;
    }
    case 'chop': {
      let v = varispeed(vocal, 4);
      v = reverb(v, sr, { roomSize: 0.3, damping: 0.4, wet: 0.25, tailSeconds: 0.5 });
      return v;
    }
    case 'khaled': {
      let v = normalize(vocal, -1);
      v = compress(v, sr, { thresholdDb: -24, ratio: 6, attackMs: 3, releaseMs: 120, makeupDb: 12 });
      v = softClip(v);
      v = reverb(v, sr, { roomSize: 0.55, damping: 0.5, wet: 0.3, tailSeconds: 0.8 });
      return v;
    }
    case 'clean':
      return new Float32Array(vocal);
  }
}

export interface RenderOptions {
  style: Style;
  /** 0..1 level of the 808 layered under the vocal. */
  boomVolume: number;
}

/** Full pipeline on decoded audio. */
export function renderTag(raw: PcmAudio, opts: RenderOptions): PcmAudio {
  let vocal = resample(raw.samples, raw.sampleRate, SAMPLE_RATE);
  vocal = trimSilence(vocal);
  if (vocal.length === 0) throw new Error('text to speech produced silence');
  vocal = normalize(vocal, -3);
  const processed = normalize(applyStyle(vocal, opts.style), -3);

  const tracks = [{ samples: processed, gain: 1 }];
  const boomLevel = Math.max(0, Math.min(1, opts.boomVolume));
  if (boomLevel > 0) {
    tracks.push({ samples: boom808({ seconds: 0.9 }), gain: boomLevel });
  }
  const mixed = normalize(softClip(gain(mix(tracks), 1.1)), -1);
  return { sampleRate: SAMPLE_RATE, samples: mixed };
}

/** Convenience wrapper: WAV in, WAV out. */
export function renderTagWav(rawWav: Uint8Array, opts: RenderOptions): Buffer {
  return encodeWav(renderTag(decodeWav(rawWav), opts));
}

/**
 * Applies playback volume (0..100) to a WAV. Uses a perceptual (squared)
 * curve so 50 sounds roughly half as loud rather than barely quieter.
 */
export function applyVolumeWav(wav: Uint8Array, volume: number): Buffer {
  const audio = decodeWav(wav);
  return encodeWav({ sampleRate: audio.sampleRate, samples: gain(audio.samples, volumeToGain(volume)) });
}

export function volumeToGain(volume: number): number {
  const v = Math.max(0, Math.min(100, volume)) / 100;
  return v * v;
}
