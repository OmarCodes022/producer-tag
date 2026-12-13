import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { resolveConfig } from '../src/config';
import { decodeWav, encodeWav } from '../src/audio/wav';
import { TagSource } from '../src/tagSource';
import { fakeVoice } from './helpers';

const repoRoot = path.resolve(__dirname, '..', '..');
const env = { username: 'nova', homedir: os.homedir() };

function setup(lookup: (c: string) => string | undefined = () => undefined) {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'producer-tag-store-'));
  const logs: string[] = [];
  const src = new TagSource({ extensionPath: repoRoot, storageDir, platform: 'linux', lookup, log: (m) => logs.push(m) });
  return { src, storageDir, logs, cleanup: () => fs.rmSync(storageDir, { recursive: true, force: true }) };
}

test('bundled source resolves to a shipped asset', async () => {
  const { src, cleanup } = setup();
  try {
    const tag = await src.prepare(resolveConfig({ source: 'bundled', bundledTag: 'hats' }, env));
    assert.equal(tag.file, path.join(repoRoot, 'media', 'tags', 'hats.wav'));
    assert.ok(fs.existsSync(tag.file));
    assert.equal(tag.fallbackReason, undefined);
  } finally {
    cleanup();
  }
});

test('missing custom file falls back to the bundled tag with a reason', async () => {
  const { src, cleanup } = setup();
  try {
    const tag = await src.prepare(resolveConfig({ source: 'file', customFile: '/definitely/not/here.wav' }, env));
    assert.match(tag.fallbackReason ?? '', /not readable/);
    assert.ok(tag.file.endsWith('808.wav'));
  } finally {
    cleanup();
  }
});

test('custom file format is sniffed from its header, not its extension', async () => {
  const { src, storageDir, cleanup } = setup();
  try {
    const fake = path.join(storageDir, 'tag.mp3');
    fs.writeFileSync(fake, encodeWav({ sampleRate: 8000, samples: new Float32Array(100) }));
    assert.equal((await src.prepare(resolveConfig({ source: 'file', customFile: fake }, env))).isWav, true);
    fs.writeFileSync(fake, Buffer.from('ID3\x04\x00 not really an mp3'));
    assert.equal((await src.prepare(resolveConfig({ source: 'file', customFile: fake }, env))).isWav, false);
  } finally {
    cleanup();
  }
});

test('tts without an engine falls back to the bundled tag with an install hint', async () => {
  const { src, cleanup } = setup();
  try {
    const tag = await src.prepare(resolveConfig({ source: 'tts', bundledTag: 'riser' }, env));
    assert.ok(tag.file.endsWith('riser.wav'));
    assert.match(tag.fallbackReason ?? '', /espeak-ng/);
  } finally {
    cleanup();
  }
});

test('tts renders through a (fake) engine, caches, and bakes in volume', { skip: process.platform === 'win32' && 'uses a POSIX shebang script' }, async () => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'producer-tag-bin-'));
  const voiceWav = path.join(bin, 'voice.wav');
  fs.writeFileSync(voiceWav, encodeWav(fakeVoice()));
  const fakeEngine = path.join(bin, 'espeak-ng');
  // Mimics `espeak-ng -w <out> -f <textfile>` by copying a canned WAV.
  fs.writeFileSync(
    fakeEngine,
    `#!/usr/bin/env node\nconst a = process.argv.slice(2);\nconst out = a[a.indexOf('-w') + 1];\nrequire('fs').readFileSync(a[a.indexOf('-f') + 1], 'utf8');\nrequire('fs').copyFileSync(${JSON.stringify(voiceWav)}, out);\n`,
    { mode: 0o755 },
  );
  let calls = 0;
  const { src, cleanup } = setup((c) => {
    if (c !== 'espeak-ng') return undefined;
    calls++;
    return fakeEngine;
  });
  try {
    const cfg = resolveConfig({ source: 'tts', tagText: 'hello', style: 'chop' }, env);
    const [a, b] = await Promise.all([src.prepare(cfg), src.prepare(cfg)]);
    assert.equal(a.fallbackReason, undefined);
    assert.equal(a.file, b.file);
    assert.equal(calls, 1, 'concurrent renders are coalesced');
    const rendered = decodeWav(fs.readFileSync(a.file));
    assert.equal(rendered.sampleRate, 44100);

    await src.prepare(cfg);
    assert.equal(calls, 1, 'second prepare hits the cache');

    const quiet = await src.withVolume(a, 50);
    assert.notEqual(quiet, a.file);
    const q = decodeWav(fs.readFileSync(quiet));
    const peakOf = (s: Float32Array) => s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(Math.abs(peakOf(q.samples) - peakOf(rendered.samples) * 0.25) < 0.01);
    assert.equal(await src.withVolume(a, 100), a.file);
  } finally {
    cleanup();
    fs.rmSync(bin, { recursive: true, force: true });
  }
});
