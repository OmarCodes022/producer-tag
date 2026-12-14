/**
 * Integration test launcher: downloads VS Code, prepares a throwaway git
 * workspace with a local bare remote, and runs ./suite inside a real
 * extension host with the extension under development loaded.
 *
 * Everything lives in a fresh directory under os.tmpdir(), with its own
 * user-data and extensions dirs, and git reads an empty global config, so
 * the developer's own settings, hooks and credentials never leak in.
 *
 * Environment knobs (all optional):
 *   VSCODE_TEST_VERSION  VS Code build to test against (default "stable")
 *   PT_EXPECT_AUDIO      "1": the machine has a working audio output, the
 *                        player must exit 0. "0": no audio device, the suite
 *                        only checks the player was spawned with the right
 *                        command and that the file it got is a valid WAV.
 *                        Default: "1" on macOS and Linux, "0" on Windows.
 *   PT_KEEP_TMP          "1" keeps the temp directory for debugging.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { downloadAndUnzipVSCode, runTests } from '@vscode/test-electron';

/**
 * VS Code 1.110+ renamed the macOS binary from Contents/MacOS/Electron to the
 * product name, which @vscode/test-electron 2.x (the last line that runs on
 * Node 20) still expects. Fall back to the only file in Contents/MacOS.
 */
function resolveExecutable(reported: string): string {
  if (process.platform !== 'darwin' || fs.existsSync(reported)) return reported;
  const dir = path.dirname(reported);
  const files = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(dir, e.name));
  if (files.length !== 1) throw new Error(`cannot find the VS Code binary in ${dir}: ${files.join(', ')}`);
  return files[0];
}

function realpath(p: string): string {
  // The native variant also expands Windows 8.3 short names (RUNNER~1), so
  // the paths we hand to git and VS Code match the ones they report back.
  return fs.realpathSync.native(p);
}

async function main(): Promise<void> {
  const extensionRoot = path.resolve(__dirname, '..', '..', '..');
  const root = realpath(fs.mkdtempSync(path.join(os.tmpdir(), 'pt-it-')));
  const ws = path.join(root, 'ws');
  const remote = path.join(root, 'remote.git');
  const gitconfig = path.join(root, 'gitconfig');
  const userData = path.join(root, 'user-data');
  const extensionsDir = path.join(root, 'extensions');

  // Isolated git: empty global config, no system config, identity via env.
  fs.writeFileSync(gitconfig, '');
  const gitEnv: Record<string, string> = {
    GIT_CONFIG_GLOBAL: gitconfig,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'PT Test',
    GIT_AUTHOR_EMAIL: 'pt@example.invalid',
    GIT_COMMITTER_NAME: 'PT Test',
    GIT_COMMITTER_EMAIL: 'pt@example.invalid',
    GIT_TERMINAL_PROMPT: '0',
  };
  Object.assign(process.env, gitEnv);

  const git = (args: string[], cwd?: string) =>
    execFileSync('git', args, { cwd, env: process.env, encoding: 'utf8' });

  git(['init', '-q', '--bare', '--initial-branch=main', remote]);
  fs.mkdirSync(ws, { recursive: true });
  git(['init', '-q', '--initial-branch=main'], ws);
  fs.writeFileSync(path.join(ws, 'beat.txt'), 'intro\n');
  fs.writeFileSync(path.join(ws, '.gitignore'), '.vscode/\n');
  fs.mkdirSync(path.join(ws, '.vscode'));
  fs.writeFileSync(
    path.join(ws, '.vscode', 'settings.json'),
    JSON.stringify(
      {
        'producerTag.source': 'bundled',
        'producerTag.cooldownSeconds': 0,
        // 100 plays the source file itself (no volume-scaled copy), so the
        // suite can tell a bundled sound from a text-to-speech render.
        'producerTag.volume': 100,
        'git.autofetch': false,
        'git.openRepositoryInParentFolders': 'always',
        'git.useIntegratedAskPass': false,
      },
      null,
      2,
    ),
  );
  git(['add', '.'], ws);
  git(['commit', '-q', '-m', 'intro'], ws);
  git(['remote', 'add', 'origin', remote], ws);
  git(['push', '-q', '-u', 'origin', 'main'], ws);

  fs.mkdirSync(path.join(userData, 'User'), { recursive: true });
  fs.writeFileSync(
    path.join(userData, 'User', 'settings.json'),
    JSON.stringify(
      {
        'security.workspace.trust.enabled': false,
        'extensions.autoUpdate': false,
        'update.mode': 'none',
        'telemetry.telemetryLevel': 'off',
      },
      null,
      2,
    ),
  );

  const expectAudio = process.env.PT_EXPECT_AUDIO ?? (process.platform === 'win32' ? '0' : '1');
  const launchArgs = [
    ws,
    '--user-data-dir',
    userData,
    '--extensions-dir',
    extensionsDir,
    '--skip-welcome',
    '--skip-release-notes',
    '--disable-workspace-trust',
  ];
  if (process.platform === 'linux') launchArgs.push('--no-sandbox', '--disable-gpu');

  console.log(`integration: platform=${process.platform} tmp=${root} expectAudio=${expectAudio}`);
  try {
    await runTests({
      vscodeExecutablePath: resolveExecutable(
        await downloadAndUnzipVSCode(process.env.VSCODE_TEST_VERSION || 'stable'),
      ),
      extensionDevelopmentPath: extensionRoot,
      extensionTestsPath: path.join(__dirname, 'suite'),
      extensionTestsEnv: { ...gitEnv, PT_WS: ws, PT_REMOTE: remote, PT_EXPECT_AUDIO: expectAudio },
      launchArgs,
    });
  } finally {
    if (process.env.PT_KEEP_TMP !== '1') {
      try {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
      } catch (e) {
        console.log(`integration: could not remove ${root}: ${e}`);
      }
    }
  }
}

main().then(
  () => {
    console.log('integration: all steps passed');
    process.exit(0);
  },
  (e) => {
    console.error('integration: failed', e);
    process.exit(1);
  },
);
