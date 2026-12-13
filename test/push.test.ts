import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { AttemptTracker, Cooldown, decidePush, detectPush, effectiveCooldown, HeadSnapshot, isPushReflogLine, lastReflogLine, MIN_DEDUPE_MS, reflogShowsNewPush } from '../src/push/detector';
import { HOOK_SCRIPT, HOOK_SNIPPET, installHook, isManagedHook, planInstall, removeHook, SIGNAL_FILE, stripSnippet } from '../src/push/hook';

const base: HeadSnapshot = { branch: 'main', commit: 'abc', upstream: 'origin/main', ahead: 2 };

test('detectPush: ahead dropping to 0 on the same commit is a push', () => {
  assert.equal(detectPush(base, { ...base, ahead: 0 }), 'push');
});

test('detectPush: first push with --set-upstream is a publish', () => {
  assert.equal(detectPush({ branch: 'feat', commit: 'abc' }, { branch: 'feat', commit: 'abc', upstream: 'origin/feat', ahead: 0 }), 'publish');
});

test('detectPush: ignores commits, resets, checkouts, pulls and no-ops', () => {
  assert.equal(detectPush(undefined, { ...base, ahead: 0 }), undefined, 'no previous state');
  assert.equal(detectPush(base, { ...base, commit: 'def', ahead: 3 }), undefined, 'new commit');
  assert.equal(detectPush(base, { ...base, commit: 'xyz', ahead: 0 }), undefined, 'reset to upstream');
  assert.equal(detectPush(base, { ...base, branch: 'dev', ahead: 0 }), undefined, 'checkout');
  assert.equal(detectPush({ ...base, ahead: 0 }, { ...base, ahead: 0 }), undefined, 'nothing changed');
  assert.equal(detectPush(base, { ...base, ahead: 1 }), undefined, 'partial');
  assert.equal(detectPush(base, { ...base, upstream: 'fork/main', ahead: 0 }), undefined, 'upstream switched');
  assert.equal(detectPush({ branch: undefined, commit: 'abc' }, { branch: undefined, commit: 'abc' }), undefined, 'detached');
  assert.equal(detectPush({ branch: 'f', commit: 'a' }, { branch: 'f', commit: 'a', upstream: 'origin/f', ahead: 1 }), undefined, 'upstream set but not pushed');
});

test('detectPush: force push after amend (diverged) still counts', () => {
  const diverged = { ...base, ahead: 1 };
  assert.equal(detectPush(diverged, { ...base, ahead: 0 }), 'push');
});

test('reflog fallback: a new "update by push" entry is a push, pulls and old entries are not', () => {
  const push = 'aaa bbb Me <me@x> 1700000000 +0100\tupdate by push';
  const pull = 'bbb ccc Me <me@x> 1700000100 +0100\tpull: fast-forward';
  const fetch = 'ccc ddd Me <me@x> 1700000200 +0100\tfetch: fast-forward';
  assert.equal(lastReflogLine(`${pull}\n${push}\n`), push);
  assert.equal(lastReflogLine(''), undefined);
  assert.ok(isPushReflogLine(push));
  assert.ok(!isPushReflogLine(pull));
  assert.ok(!isPushReflogLine(fetch));
  assert.ok(!isPushReflogLine(undefined));
  assert.ok(reflogShowsNewPush(pull, push), 'new push entry');
  assert.ok(reflogShowsNewPush(null, push), 'first entry of a new reflog');
  assert.ok(!reflogShowsNewPush(push, push), 'same entry seen again');
  assert.ok(!reflogShowsNewPush(push, fetch), 'fetch');
  assert.ok(!reflogShowsNewPush(undefined, push), 'baseline not read yet');
});

test('decidePush: reflog wins when present, snapshots cover the rest', () => {
  const push = 'aaa bbb Me <me@x> 1700000000 +0100\tupdate by push';
  const older = 'zzz aaa Me <me@x> 1699999999 +0100\tupdate by push';
  const same = { sameUpstream: true };
  assert.equal(decidePush(undefined, { ...same, prevLine: older, nextLine: push }), 'push', 'commit+push in one refresh');
  assert.equal(decidePush('push', { ...same, prevLine: push, nextLine: push }), undefined, 'already announced from the reflog');
  assert.equal(decidePush('push', { ...same, prevLine: null, nextLine: undefined }), 'push', 'no reflog: snapshot heuristic');
  assert.equal(decidePush('push', { ...same, prevLine: undefined, nextLine: push }), 'push', 'baseline not read yet');
  assert.equal(decidePush('publish', { sameUpstream: false, prevLine: null, nextLine: push }), 'publish');
  assert.equal(decidePush(undefined, { sameUpstream: false, prevLine: null, nextLine: push }), undefined, 'upstream switched');
});

test('Cooldown and dedupe floor', () => {
  let now = 0;
  const c = new Cooldown(() => now);
  assert.ok(c.tryAcquire(5000));
  now = 4999;
  assert.ok(!c.tryAcquire(5000));
  now = 5000;
  assert.ok(c.tryAcquire(5000));
  c.reset();
  assert.ok(c.tryAcquire(5000));
  assert.equal(effectiveCooldown(0), MIN_DEDUPE_MS);
  assert.equal(effectiveCooldown(10_000), 10_000);
});

test('AttemptTracker suppresses the confirmation of an announced push', () => {
  let now = 0;
  const t = new AttemptTracker(60_000, () => now);
  assert.equal(t.consumeSuccess('/r'), false);
  t.markAttempt('C:\\Repo\\');
  now = 30_000;
  assert.equal(t.consumeSuccess('c:/repo'), true);
  assert.equal(t.consumeSuccess('c:/repo'), false, 'consumed once');
  t.markAttempt('/r');
  now = 200_000;
  assert.equal(t.consumeSuccess('/r'), false, 'stale attempt');
});

test('hook content and install planning', () => {
  assert.ok(HOOK_SCRIPT.startsWith('#!/bin/sh\n'));
  assert.ok(isManagedHook(HOOK_SCRIPT));
  assert.ok(HOOK_SCRIPT.includes(SIGNAL_FILE));
  assert.ok(!HOOK_SCRIPT.includes('\r'), 'LF line endings so sh works on Windows too');
  assert.deepEqual(planInstall(undefined), { action: 'create' });
  assert.deepEqual(planInstall('  \n'), { action: 'create' });
  assert.deepEqual(planInstall(HOOK_SCRIPT), { action: 'update' });
  assert.deepEqual(planInstall('#!/bin/sh\nnpm run lint\n'), { action: 'conflict' });
  const theirs = `#!/bin/sh\nnpm test\n${HOOK_SNIPPET}\nexit 0\n`;
  assert.equal(stripSnippet(theirs), '#!/bin/sh\nnpm test\nexit 0\n');
});

const hasGit = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

test('hook install/remove on a real repo, and the hook signals the extension', { skip: !hasGit && 'git not installed' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'producer-tag-'));
  // Isolate from the developer's global/system git config: a global
  // core.hooksPath (husky, older producer-tag CLI) would redirect the hook.
  const savedEnv = { global: process.env.GIT_CONFIG_GLOBAL, nosystem: process.env.GIT_CONFIG_NOSYSTEM };
  const emptyConfig = path.join(dir, 'empty-gitconfig');
  fs.writeFileSync(emptyConfig, '');
  process.env.GIT_CONFIG_GLOBAL = emptyConfig;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  try {
    execFileSync('git', ['init', '-q', dir]);
    const res = await installHook('git', dir);
    assert.equal(res.status, 'installed');
    const hookFile = path.join(dir, '.git', 'hooks', 'pre-push');
    assert.equal(fs.readFileSync(hookFile, 'utf8'), HOOK_SCRIPT);
    assert.equal((await installHook('git', dir)).status, 'updated');

    if (process.platform !== 'win32') {
      execFileSync(hookFile, ['origin', 'https://example.invalid/repo.git'], { cwd: dir, input: '' });
      assert.ok(fs.existsSync(path.join(dir, '.git', SIGNAL_FILE)), 'hook wrote the signal file');
    }

    assert.equal((await removeHook('git', dir)).status, 'removed');
    assert.ok(!fs.existsSync(hookFile));
    assert.equal((await removeHook('git', dir)).status, 'absent');

    fs.writeFileSync(hookFile, '#!/bin/sh\necho mine\n');
    assert.equal((await installHook('git', dir)).status, 'conflict');
    assert.equal((await removeHook('git', dir)).status, 'not-ours');
    assert.equal(fs.readFileSync(hookFile, 'utf8'), '#!/bin/sh\necho mine\n');
  } finally {
    restoreEnv('GIT_CONFIG_GLOBAL', savedEnv.global);
    restoreEnv('GIT_CONFIG_NOSYSTEM', savedEnv.nosystem);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}
