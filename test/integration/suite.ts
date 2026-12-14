/**
 * Runs inside the VS Code extension host, in the same process as the
 * extension under test. It wraps child_process.spawn and execFile (the
 * bundled extension looks them up on the module at call time) to record
 * every player and text-to-speech process the extension starts, while still
 * running them for real.
 *
 * Audio devices: when PT_EXPECT_AUDIO is "1" every player process must exit
 * 0, which means the sound really went to an output (a real device, or a
 * PulseAudio null sink on Linux CI). When it is "0" (CI machines without any
 * audio device, such as the Windows runners) the suite cannot hear anything,
 * so it asserts the player was spawned with the expected command and that
 * the file handed to it is a valid, non-silent WAV, and logs the exit code.
 */
// Plain require (not `import * as`), so we patch the real module object that
// the extension also uses, not an interop copy.
import cp = require('child_process');
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { decodeWav } from '../../src/audio/wav';

type Kind = 'player' | 'tts';

interface Call {
  kind: Kind;
  name: string;
  args: string[];
  env: Record<string, string | undefined>;
  t: number;
  exit?: number | null;
  /** The file the player was asked to play. */
  file?: string;
  /** Copy of the raw TTS output, taken as soon as the engine exits. */
  rawCopy?: string;
}

const PLATFORM = process.platform;
const EXPECT_AUDIO = process.env.PT_EXPECT_AUDIO === '1';
const WS = process.env.PT_WS as string;
const REMOTE = process.env.PT_REMOTE as string;
const SCRATCH = path.join(path.dirname(WS), 'scratch');
fs.mkdirSync(SCRATCH, { recursive: true });

const LINUX_PLAYERS = new Set(['pw-play', 'paplay', 'aplay', 'ffplay', 'mpv', 'play']);
const UNIX_TTS = new Set(['say', 'espeak-ng', 'espeak', 'pico2wave']);

function baseName(command: string): string {
  return path.basename(String(command)).replace(/\.exe$/i, '').toLowerCase();
}

function classify(command: string, env: Record<string, string | undefined>): Kind | undefined {
  const name = baseName(command);
  if (PLATFORM === 'win32') {
    if (name !== 'powershell' && name !== 'pwsh') return undefined;
    if (env.PRODUCER_TAG_OUT) return 'tts';
    if (env.PRODUCER_TAG_FILE) return 'player';
    return undefined;
  }
  if (PLATFORM === 'darwin' && name === 'afplay') return 'player';
  if (PLATFORM !== 'darwin' && LINUX_PLAYERS.has(name)) return 'player';
  if (UNIX_TTS.has(name)) return 'tts';
  return undefined;
}

function argAfter(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

function ttsOutFile(c: Call): string | undefined {
  if (PLATFORM === 'win32') return c.env.PRODUCER_TAG_OUT;
  if (c.name === 'say') return argAfter(c.args, '-o');
  return argAfter(c.args, '-w');
}

const calls: Call[] = [];
let rawCount = 0;

function record(command: string, args: unknown, options: unknown, child: cp.ChildProcess): void {
  const argv = Array.isArray(args) ? args.map(String) : [];
  const opts = (Array.isArray(args) ? options : args) as { env?: Record<string, string | undefined> } | undefined;
  const env = opts && typeof opts === 'object' && opts.env ? opts.env : {};
  const kind = classify(command, env);
  if (!kind) return;
  const rec: Call = { kind, name: baseName(command), args: argv, env, t: Date.now() };
  if (kind === 'player') rec.file = PLATFORM === 'win32' ? env.PRODUCER_TAG_FILE : argv[argv.length - 1];
  calls.push(rec);
  console.log(`  [${kind}] ${rec.name} ${kind === 'player' ? rec.file : ''}`);
  child.on('exit', (code) => {
    rec.exit = code;
    if (kind === 'tts') {
      // The extension deletes the raw engine output right after processing
      // it, so keep a copy to check what the OS engine itself produced.
      const out = ttsOutFile(rec);
      if (out && fs.existsSync(out)) {
        rec.rawCopy = path.join(SCRATCH, `raw-${++rawCount}.wav`);
        fs.copyFileSync(out, rec.rawCopy);
      }
    }
  });
}

const realSpawn = cp.spawn;
const realExecFile = cp.execFile;
(cp as { spawn: unknown }).spawn = function (this: unknown, command: string, ...rest: unknown[]) {
  const child = (realSpawn as (...a: unknown[]) => cp.ChildProcess).call(this, command, ...rest);
  record(command, rest[0], rest[1], child);
  return child;
};
(cp as { execFile: unknown }).execFile = function (this: unknown, command: string, ...rest: unknown[]) {
  const child = (realExecFile as (...a: unknown[]) => cp.ChildProcess).call(this, command, ...rest);
  record(command, rest[0], rest[1], child);
  return child;
};

// --- helpers ---------------------------------------------------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(pred: () => T | undefined | false, ms: number, what: string): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = pred();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out after ${ms}ms waiting for ${what}`);
    await sleep(200);
  }
}

function git(args: string[], cwd = WS): string {
  return cp.execFileSync('git', args, { cwd, encoding: 'utf8' });
}

let bar = 0;
function commit(): void {
  bar++;
  fs.appendFileSync(path.join(WS, 'beat.txt'), `bar ${bar}\n`);
  git(['commit', '-q', '-am', `bar ${bar}`]);
}

const playersSince = (t: number) => calls.filter((c) => c.kind === 'player' && c.t >= t);
const cfg = () => vscode.workspace.getConfiguration('producerTag');
const bundledDir = path.join('media', 'tags');

function expectedPlayer(c: Call): void {
  if (PLATFORM === 'darwin' && c.name !== 'afplay') throw new Error(`expected afplay, got ${c.name}`);
  if (PLATFORM === 'win32') {
    const script = c.args[c.args.length - 1] ?? '';
    if (!/System\.Media\.SoundPlayer/.test(script)) throw new Error(`unexpected Windows player script: ${script}`);
  }
  if (PLATFORM === 'linux' && !['pw-play', 'paplay', 'aplay'].includes(c.name)) {
    throw new Error(`expected a WAV player (pw-play, paplay, aplay), got ${c.name}`);
  }
}

/** Checks a WAV decodes and is not silence; returns a short description. */
function checkWav(file: string, label: string): string {
  const buf = fs.readFileSync(file);
  const audio = decodeWav(buf);
  let peak = 0;
  for (const s of audio.samples) peak = Math.max(peak, Math.abs(s));
  const secs = audio.samples.length / audio.sampleRate;
  if (secs < 0.2) throw new Error(`${label} is too short (${secs.toFixed(2)}s)`);
  if (peak < 0.01) throw new Error(`${label} is silent (peak ${peak})`);
  return `${label} ${audio.sampleRate} Hz ${secs.toFixed(2)}s peak ${peak.toFixed(2)}`;
}

/**
 * Waits for a player process started after `since`, then for it to exit,
 * then verifies it per the audio mode. Gives the Git extension `naturalMs`
 * to notice a terminal change by itself (it only watches the disk while the
 * window is focused), then runs `git.refresh` once, as a user would by
 * clicking refresh, so headless CI windows behave deterministically.
 */
async function waitPlay(
  since: number,
  what: string,
  opts: { naturalMs?: number; totalMs?: number; refresh?: boolean } = {},
): Promise<{ call: Call; note: string }> {
  const { naturalMs = 8000, totalMs = 60000, refresh = false } = opts;
  let refreshed = false;
  let call = playersSince(since)[0];
  if (!call && refresh) {
    call = await waitFor(() => playersSince(since)[0], naturalMs, what).catch(() => undefined as unknown as Call);
    if (!call) {
      refreshed = true;
      await vscode.commands.executeCommand('git.refresh');
    }
  }
  call = call ?? (await waitFor(() => playersSince(since)[0], totalMs, `a player for ${what}`));
  expectedPlayer(call);
  await waitFor(() => call.exit !== undefined, 40000, `${call.name} to exit for ${what}`);
  if (!call.file) throw new Error('player got no file');
  const wav = checkWav(call.file, path.basename(call.file));
  let note: string;
  if (EXPECT_AUDIO) {
    if (call.exit !== 0) throw new Error(`${call.name} exited ${call.exit} for ${what}`);
    note = `PLAYED via ${call.name} (exit 0)`;
  } else {
    note = `SPAWNED ${call.name} (exit ${call.exit}, no audio device so not heard), WAV verified`;
  }
  return { call, note: `${note}; ${wav}${refreshed ? '; needed git.refresh' : ''}` };
}

/** Asserts exactly one player ran for this event, after a settle period. */
async function assertOnce(since: number, what: string, settleMs = 6000): Promise<void> {
  await sleep(settleMs);
  const n = playersSince(since).length;
  if (n !== 1) throw new Error(`expected 1 playback for ${what}, got ${n}`);
}

async function assertSilent(since: number, what: string, ms: number, refresh: boolean): Promise<void> {
  await sleep(ms / 2);
  if (refresh) await vscode.commands.executeCommand('git.refresh');
  await sleep(ms / 2);
  const n = playersSince(since).length;
  if (n) throw new Error(`${n} playback(s) during ${what}`);
}

/** Commits and waits until the Git extension shows the branch ahead. */
async function commitAndSeeAhead(repo: RepoLike): Promise<string> {
  commit();
  const seen = await waitFor(() => repo.state.HEAD?.ahead === 1, 6000, 'ahead=1').then(
    () => 'seen on its own',
    async () => {
      await vscode.commands.executeCommand('git.refresh');
      await waitFor(() => repo.state.HEAD?.ahead === 1, 20000, 'ahead=1 after git.refresh');
      return 'seen after git.refresh';
    },
  );
  return seen;
}

interface RepoLike {
  state: { HEAD?: { ahead?: number; commit?: string } };
  push(): Promise<void>;
  status(): Promise<void>;
}

// --- the suite ---------------------------------------------------------------

export async function run(): Promise<void> {
  const results: Array<{ name: string; ok: boolean; detail: string }> = [];
  const step = async (name: string, fn: () => Promise<string>) => {
    console.log(`STEP ${name}`);
    try {
      const detail = await fn();
      results.push({ name, ok: true, detail });
      console.log(`PASS ${name} :: ${detail}`);
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      results.push({ name, ok: false, detail });
      console.log(`FAIL ${name} :: ${detail}`);
    }
    // Stay clear of the extension's 2 s duplicate-push floor between steps.
    await sleep(2500);
  };

  console.log(`suite: platform=${PLATFORM} expectAudio=${EXPECT_AUDIO} vscode=${vscode.version}`);
  const ext = vscode.extensions.getExtension('OmarCodes022.producer-tag');

  await step('extension activates', async () => {
    if (!ext) throw new Error('extension not found');
    await ext.activate();
    if (!ext.isActive) throw new Error('not active');
    return 'active';
  });

  await step('commands registered', async () => {
    const all = await vscode.commands.getCommands(true);
    const want = ['play', 'setCustomTag', 'toggle', 'chooseStyle', 'installHook', 'removeHook', 'showLog'].map(
      (c) => `producerTag.${c}`,
    );
    const missing = want.filter((c) => !all.includes(c));
    if (missing.length) throw new Error(`missing ${missing.join(', ')}`);
    return `${want.length} commands`;
  });

  const gitExt = vscode.extensions.getExtension('vscode.git');
  if (!gitExt) throw new Error('built-in git extension missing');
  const gitApi = (gitExt.isActive ? gitExt.exports : await gitExt.activate()).getAPI(1);
  const repo = (await waitFor(() => gitApi.repositories[0], 60000, 'the git repository')) as RepoLike;
  // Let the extension's watcher take its first snapshot and read the reflog.
  await sleep(4000);

  await step('Play Tag command plays (bundled)', async () => {
    const t = Date.now();
    await vscode.commands.executeCommand('producerTag.play');
    const { call, note } = await waitPlay(t, 'Play Tag');
    if (!call.file?.includes(bundledDir)) throw new Error(`expected a bundled file, got ${call.file}`);
    return note;
  });

  await step('commit alone stays silent', async () => {
    const t = Date.now();
    commit();
    await repo.status();
    await assertSilent(t, 'a plain commit', 5000, false);
    return 'silent';
  });

  await step('push via repository.push() plays once', async () => {
    const t = Date.now();
    await repo.push();
    const { note } = await waitPlay(t, 'API push');
    await assertOnce(t, 'API push');
    return note;
  });

  await step('terminal git push plays once', async () => {
    const seen = await commitAndSeeAhead(repo);
    const t = Date.now();
    git(['push', '-q', 'origin', 'main']);
    const { note } = await waitPlay(t, 'terminal push', { refresh: true });
    await assertOnce(t, 'terminal push');
    return `${note}; commit ${seen}`;
  });

  await step('terminal git commit && git push plays once', async () => {
    commit();
    const t = Date.now();
    git(['push', '-q', 'origin', 'main']);
    const { note } = await waitPlay(t, 'commit && push', { refresh: true });
    await assertOnce(t, 'commit && push');
    return note;
  });

  await step("terminal git pull of someone else's commit stays silent", async () => {
    const other = path.join(path.dirname(WS), 'other');
    fs.rmSync(other, { recursive: true, force: true });
    cp.execFileSync('git', ['clone', '-q', REMOTE, other]);
    fs.writeFileSync(path.join(other, 'theirs.txt'), 'x\n');
    git(['add', '.'], other);
    git(['commit', '-q', '-m', 'theirs'], other);
    git(['push', '-q'], other);
    const t = Date.now();
    git(['pull', '-q', '--ff-only']);
    await assertSilent(t, 'a pull', 10000, true);
    return 'silent (checked with and without git.refresh)';
  });

  await step('source=tts: Play Tag renders with the OS engine and plays', async () => {
    const t = Date.now();
    await cfg().update('source', 'tts', vscode.ConfigurationTarget.Workspace);
    await cfg().update('tagText', 'test on the beat', vscode.ConfigurationTarget.Workspace);
    // The extension pre-renders the tag shortly after the settings change.
    const tts = await waitFor(() => calls.find((c) => c.kind === 'tts' && c.t >= t), 30000, 'the TTS engine');
    await waitFor(() => tts.exit !== undefined, 60000, `${tts.name} to finish`);
    if (tts.exit !== 0) throw new Error(`${tts.name} exited ${tts.exit}`);
    if (!tts.rawCopy) throw new Error(`${tts.name} produced no output file`);
    const raw = checkWav(tts.rawCopy, `${tts.name} raw output`);
    const tp = Date.now();
    await vscode.commands.executeCommand('producerTag.play');
    const { call, note } = await waitPlay(tp, 'tts Play Tag');
    if (call.file?.includes(bundledDir)) throw new Error(`fell back to the bundled tag: ${call.file}`);
    if (!/tag-[0-9a-f]+\.wav$/.test(call.file ?? '')) throw new Error(`unexpected render file ${call.file}`);
    const engine = PLATFORM === 'win32' ? 'SAPI (System.Speech)' : tts.name;
    return `${engine}: ${raw}; ${note}`;
  });

  await step('source=tts: terminal commit && push plays the render once', async () => {
    commit();
    const t = Date.now();
    git(['push', '-q', 'origin', 'main']);
    const { call, note } = await waitPlay(t, 'tts push', { refresh: true });
    if (call.file?.includes(bundledDir)) throw new Error(`fell back to the bundled tag: ${call.file}`);
    await assertOnce(t, 'tts push');
    return note;
  });

  await step('enabled=false: push stays silent', async () => {
    await cfg().update('enabled', false, vscode.ConfigurationTarget.Workspace);
    await sleep(1500);
    const t = Date.now();
    commit();
    git(['push', '-q', 'origin', 'main']);
    await assertSilent(t, 'a push while disabled', 10000, true);
    return 'silent (checked with and without git.refresh)';
  });

  await cfg().update('enabled', undefined, vscode.ConfigurationTarget.Workspace);

  console.log(
    'CALLS ' +
      JSON.stringify(calls.map((c) => ({ kind: c.kind, name: c.name, file: c.file, exit: c.exit })), null, 0),
  );
  console.log(`RESULTS platform=${PLATFORM} expectAudio=${EXPECT_AUDIO}`);
  for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'} ${r.name} :: ${r.detail}`);
  const failed = results.filter((r) => !r.ok);
  console.log(`SUMMARY ${results.length - failed.length}/${results.length} passed`);
  if (failed.length) throw new Error(`${failed.length} integration step(s) failed`);
}
