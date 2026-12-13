/**
 * Regenerates the bundled tag sounds in media/tags/ from the synthesizers in
 * src/audio/synth.ts. Run with `npm run generate:tags`.
 */
import * as fs from 'fs';
import * as path from 'path';
import { BUNDLED_TAGS, SAMPLE_RATE } from '../src/audio/synth';
import { encodeWav } from '../src/audio/wav';

const outDir = path.resolve(__dirname, '..', '..', 'media', 'tags');
fs.mkdirSync(outDir, { recursive: true });

for (const [name, make] of Object.entries(BUNDLED_TAGS)) {
  const file = path.join(outDir, `${name}.wav`);
  const wav = encodeWav({ sampleRate: SAMPLE_RATE, samples: make() });
  fs.writeFileSync(file, wav);
  console.log(`wrote ${path.relative(process.cwd(), file)} (${(wav.length / 1024).toFixed(0)} KiB)`);
}
