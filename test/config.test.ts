import assert from 'node:assert/strict';
import * as path from 'node:path';
import { test } from 'node:test';
import { DEFAULTS, expandHome, expandTagText, isAbsoluteAnyOs, renderCacheKey, resolveConfig } from '../src/config';

// A home folder that is absolute on the OS running the tests, as os.homedir() is.
const env = { username: 'nova', homedir: process.platform === 'win32' ? 'C:\\Users\\nova' : '/home/nova' };

test('defaults resolve cleanly with no warnings', () => {
  const c = resolveConfig({}, env);
  assert.equal(c.enabled, true);
  assert.equal(c.source, 'tts');
  assert.equal(c.tagText, 'nova on the beat');
  assert.equal(c.style, 'metro');
  assert.equal(c.bundledTag, '808');
  assert.equal(c.volume, DEFAULTS.volume);
  assert.equal(c.trigger, 'success');
  assert.equal(c.cooldownMs, 5000);
  assert.deepEqual(c.warnings, []);
});

test('invalid enum values fall back with a warning', () => {
  const c = resolveConfig({ source: 'radio', style: 'trap', bundledTag: 'cowbell', trigger: 'always' }, env);
  assert.equal(c.source, 'tts');
  assert.equal(c.style, 'metro');
  assert.equal(c.bundledTag, '808');
  assert.equal(c.trigger, 'success');
  assert.equal(c.warnings.length, 4);
});

test('numbers are clamped and wrong types ignored', () => {
  const c = resolveConfig({ volume: 250, boomVolume: -1, cooldownSeconds: 99999, enabled: 'yes' }, env);
  assert.equal(c.volume, 100);
  assert.equal(c.boomVolume, 0);
  assert.equal(c.cooldownMs, 3600_000);
  assert.equal(c.enabled, true);
  assert.equal(resolveConfig({ volume: Number.NaN }, env).volume, DEFAULTS.volume);
  assert.equal(resolveConfig({ volume: 33.6 }, env).volume, 34);
});

test('tag text: placeholders, whitespace, empty and too long', () => {
  assert.equal(expandTagText('  ${user}\n  on   the ${user} beat ', 'kai'), 'kai on the kai beat');
  assert.equal(expandTagText('${user}', '  '), 'producer');
  const empty = resolveConfig({ tagText: '   ' }, env);
  assert.equal(empty.tagText, 'nova on the beat');
  assert.equal(empty.warnings.length, 1);
  const long = resolveConfig({ tagText: 'a'.repeat(500) }, env);
  assert.equal(long.tagText.length, 200);
});

test('custom file: home expansion and absolute path validation', () => {
  const c = resolveConfig({ source: 'file', customFile: '~/tags/me.wav' }, env);
  assert.equal(c.source, 'file');
  assert.equal(c.customFile, path.join(env.homedir, 'tags/me.wav'));

  const rel = resolveConfig({ source: 'file', customFile: 'tags/me.wav' }, env);
  assert.equal(rel.customFile, '');
  assert.equal(rel.source, 'bundled', 'falls back to bundled when the file is unusable');
  assert.equal(rel.warnings.length, 2);

  const win = resolveConfig({ source: 'file', customFile: 'C:\\Users\\nova\\tag.mp3' }, env);
  assert.equal(win.customFile, 'C:\\Users\\nova\\tag.mp3');
});

test('expandHome and isAbsoluteAnyOs', () => {
  assert.equal(expandHome('~', '/h'), '/h');
  assert.equal(expandHome('/abs/~x', '/h'), '/abs/~x');
  assert.ok(isAbsoluteAnyOs('/x'));
  assert.ok(isAbsoluteAnyOs('D:/music/x.wav'));
  assert.ok(isAbsoluteAnyOs('\\\\server\\share\\x.wav'));
  assert.ok(!isAbsoluteAnyOs('x.wav'));
  assert.ok(!isAbsoluteAnyOs('C:x.wav'));
});

test('render cache key changes with any render input', () => {
  const base = { text: 'a', voice: '', style: 'metro', boomVolume: 0.7, platform: 'linux', version: 1 };
  const k = renderCacheKey(base);
  assert.equal(k, renderCacheKey({ ...base }));
  for (const change of [{ text: 'b' }, { voice: 'v' }, { style: 'chop' }, { boomVolume: 0.6 }, { platform: 'darwin' }, { version: 2 }]) {
    assert.notEqual(renderCacheKey({ ...base, ...change }), k);
  }
});
