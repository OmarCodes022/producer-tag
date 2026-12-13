import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { STYLE_DESCRIPTIONS, STYLES } from './audio/render';
import { AudioPlayer } from './audioPlayer';
import { DEFAULTS, RawConfig, resolveConfig, ResolvedConfig } from './config';
import { whichNow } from './platform/which';
import { AttemptTracker, Cooldown, effectiveCooldown } from './push/detector';
import { GitPushWatcher } from './push/gitWatcher';
import { HOOK_SNIPPET, installHook, removeHook } from './push/hook';
import { errMsg, TagSource } from './tagSource';

const SECTION = 'producerTag';

let log: vscode.OutputChannel;

function readConfig(): ResolvedConfig {
  const c = vscode.workspace.getConfiguration(SECTION);
  const raw: RawConfig = {};
  for (const key of Object.keys(DEFAULTS) as Array<keyof typeof DEFAULTS>) raw[key] = c.get(key);
  let username = '';
  try {
    username = os.userInfo().username;
  } catch {
    username = process.env.USER || process.env.USERNAME || '';
  }
  return resolveConfig(raw, { username, homedir: os.homedir() });
}

export async function activate(ctx: vscode.ExtensionContext): Promise<void> {
  log = vscode.window.createOutputChannel('Producer Tag');
  ctx.subscriptions.push(log);
  const write = (msg: string) => log.appendLine(`[${new Date().toLocaleTimeString()}] ${msg}`);

  const lookup = (cmd: string) => whichNow(cmd);
  const tags = new TagSource({
    extensionPath: ctx.extensionPath,
    storageDir: ctx.globalStorageUri.fsPath,
    platform: process.platform,
    lookup,
    log: write,
  });
  const player = new AudioPlayer(process.platform, lookup, write);
  ctx.subscriptions.push({ dispose: () => player.stop() });

  const cooldown = new Cooldown();
  const attempts = new AttemptTracker();
  const warnedFallback = new Set<string>();

  let cfg = readConfig();
  cfg.warnings.forEach((w) => write(`settings: ${w}`));

  // --- playback ---------------------------------------------------------

  const playTag = async (reason: string, opts: { force?: boolean } = {}) => {
    if (!opts.force && !cfg.enabled) return;
    if (cfg.volume === 0) {
      write(`${reason}: volume is 0, staying quiet`);
      return;
    }
    const tag = await tags.prepare(cfg);
    if (tag.fallbackReason) {
      write(`falling back to the bundled tag: ${tag.fallbackReason}`);
      if (!warnedFallback.has(tag.fallbackReason)) {
        warnedFallback.add(tag.fallbackReason);
        void vscode.window
          .showWarningMessage(`Producer Tag: ${tag.fallbackReason}`, 'Open Settings')
          .then((pick) => pick && vscode.commands.executeCommand('workbench.action.openSettings', SECTION));
      }
    }
    write(`${reason}: dropping ${tag.label}`);
    const file = await tags.withVolume(tag, cfg.volume);
    await player.play(file, tag.isWav, cfg.volume);
  };

  const safePlay = (reason: string, opts?: { force?: boolean; interactive?: boolean }) =>
    playTag(reason, opts).catch((e) => {
      write(`playback failed: ${errMsg(e)}`);
      if (opts?.interactive) void vscode.window.showErrorMessage(`Producer Tag: ${errMsg(e)}`);
    });

  // Pre-render TTS tags so a push plays instantly instead of waiting on TTS.
  let prerenderTimer: NodeJS.Timeout | undefined;
  const prerender = () => {
    if (prerenderTimer) clearTimeout(prerenderTimer);
    prerenderTimer = setTimeout(() => {
      if (cfg.enabled && cfg.source === 'tts') {
        tags.renderTts(cfg).catch((e) => write(`pre-render skipped: ${errMsg(e)}`));
      }
    }, 750);
  };
  ctx.subscriptions.push({ dispose: () => prerenderTimer && clearTimeout(prerenderTimer) });

  // --- push detection -----------------------------------------------------

  const watcher = new GitPushWatcher(({ repoRoot, kind }) => {
    if (!cfg.enabled) return;
    const name = path.basename(repoRoot);
    if (kind === 'attempt') {
      if (cfg.trigger !== 'attempt') return;
      attempts.markAttempt(repoRoot);
    } else if (attempts.consumeSuccess(repoRoot)) {
      write(`push to ${name} confirmed (tag already played on attempt)`);
      return;
    }
    if (!cooldown.tryAcquire(effectiveCooldown(cfg.cooldownMs))) {
      write(`push (${kind}) in ${name}: cooling down, skipped`);
      return;
    }
    void safePlay(`push (${kind}) in ${name}`);
  }, write);
  ctx.subscriptions.push(watcher);
  watcher.start().catch((e) => write(`git integration failed: ${errMsg(e)}`));

  // --- status bar -----------------------------------------------------------

  const status = vscode.window.createStatusBarItem('producerTag.status', vscode.StatusBarAlignment.Right, 100);
  status.name = 'Producer Tag';
  status.command = 'producerTag.play';
  ctx.subscriptions.push(status);
  const refreshStatus = () => {
    if (!cfg.showStatusBar) {
      status.hide();
      return;
    }
    status.text = cfg.enabled ? '$(megaphone) Tag' : '$(mute) Tag';
    const what =
      cfg.source === 'tts'
        ? `"${cfg.tagText}" (${cfg.style})`
        : cfg.source === 'file'
          ? path.basename(cfg.customFile)
          : `bundled "${cfg.bundledTag}"`;
    status.tooltip = new vscode.MarkdownString(
      `**Producer Tag** ${cfg.enabled ? 'on' : 'off'}\n\n${what}\n\nClick to preview`,
    );
    status.show();
  };
  refreshStatus();
  prerender();

  ctx.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration(SECTION)) return;
      cfg = readConfig();
      cfg.warnings.forEach((w) => write(`settings: ${w}`));
      refreshStatus();
      prerender();
    }),
  );

  // --- commands -----------------------------------------------------------

  const update = (key: string, value: unknown) =>
    vscode.workspace.getConfiguration(SECTION).update(key, value, vscode.ConfigurationTarget.Global);

  const pickRepo = async (): Promise<string | undefined> => {
    const repos = watcher.repositories;
    if (repos.length === 0) {
      void vscode.window.showWarningMessage('Producer Tag: open a Git repository first.');
      return undefined;
    }
    if (repos.length === 1) return repos[0].rootUri.fsPath;
    const pick = await vscode.window.showQuickPick(
      repos.map((r) => ({ label: path.basename(r.rootUri.fsPath), description: r.rootUri.fsPath })),
      { placeHolder: 'Which repository?' },
    );
    return pick?.description;
  };

  ctx.subscriptions.push(
    vscode.commands.registerCommand('producerTag.play', () =>
      vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: 'Producer Tag: dropping the tag' },
        () => safePlay('preview', { force: true, interactive: true }),
      ),
    ),

    vscode.commands.registerCommand('producerTag.toggle', async () => {
      const next = !cfg.enabled;
      await update('enabled', next);
      void vscode.window.showInformationMessage(
        next ? 'Producer Tag is on. Push something.' : 'Producer Tag is off. Silent pushes.',
      );
    }),

    vscode.commands.registerCommand('producerTag.setCustomTag', async () => {
      const choice = await vscode.window.showQuickPick(
        [
          { id: 'tts', label: '$(record) Say a phrase', detail: 'Text to speech with producer effects' },
          { id: 'file', label: '$(file-media) Use my own audio file', detail: 'WAV recommended, MP3 works on most systems' },
          { id: 'bundled', label: '$(package) Use a bundled sound', detail: 'Works everywhere, nothing to install' },
        ],
        { placeHolder: 'What should your tag be?' },
      );
      if (!choice) return;

      if (choice.id === 'tts') {
        const text = await vscode.window.showInputBox({
          prompt: 'Your tag phrase (${user} becomes your user name)',
          value: vscode.workspace.getConfiguration(SECTION).get<string>('tagText') ?? DEFAULTS.tagText,
          validateInput: (v) => (v.trim() ? (v.length > 200 ? 'Keep it under 200 characters' : undefined) : 'Say something'),
        });
        if (text === undefined) return;
        await update('tagText', text.trim());
        await update('source', 'tts');
      } else if (choice.id === 'file') {
        const files = await vscode.window.showOpenDialog({
          canSelectMany: false,
          openLabel: 'Use as tag',
          filters: { Audio: ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'flac', 'aiff'] },
        });
        if (!files?.[0]) return;
        await update('customFile', files[0].fsPath);
        await update('source', 'file');
      } else {
        const pick = await vscode.window.showQuickPick(
          [
            { label: '808', description: 'A deep 808 sub drop' },
            { label: 'hats', description: 'Hi-hat roll into an 808' },
            { label: 'riser', description: 'Noise riser that lands on an 808' },
          ],
          { placeHolder: 'Pick a bundled sound' },
        );
        if (!pick) return;
        await update('bundledTag', pick.label);
        await update('source', 'bundled');
      }
      cfg = readConfig();
      refreshStatus();
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Producer Tag: cooking your tag...' },
        () => safePlay('new tag preview', { force: true, interactive: true }),
      );
    }),

    vscode.commands.registerCommand('producerTag.chooseStyle', async () => {
      const pick = await vscode.window.showQuickPick(
        STYLES.map((s) => ({ label: s, description: STYLE_DESCRIPTIONS[s], picked: s === cfg.style })),
        { placeHolder: 'Effect style for your text-to-speech tag' },
      );
      if (!pick) return;
      await update('style', pick.label);
      cfg = readConfig();
      if (cfg.source === 'tts') await safePlay('style preview', { force: true, interactive: true });
    }),

    vscode.commands.registerCommand('producerTag.installHook', async () => {
      if (!vscode.workspace.isTrusted) return;
      const root = await pickRepo();
      if (!root) return;
      try {
        const res = await installHook(watcher.gitPath, root);
        if (res.status === 'conflict') {
          const pick = await vscode.window.showWarningMessage(
            `Producer Tag: ${res.hookFile} already exists and is not ours, so it was left untouched. ` +
              'Copy the snippet into it to signal pushes.',
            'Copy Snippet',
          );
          if (pick) await vscode.env.clipboard.writeText(HOOK_SNIPPET);
          return;
        }
        write(`hook ${res.status}: ${res.hookFile}`);
        const extra = cfg.trigger === 'attempt' ? '' : ' Set "Producer Tag: Trigger" to "attempt" to use it.';
        const pick = await vscode.window.showInformationMessage(
          `Producer Tag: pre-push hook ${res.status} in ${path.basename(root)}.${extra}`,
          ...(cfg.trigger === 'attempt' ? [] : ['Use "attempt"']),
        );
        if (pick) await update('trigger', 'attempt');
      } catch (e) {
        void vscode.window.showErrorMessage(`Producer Tag: could not install the hook: ${errMsg(e)}`);
      }
    }),

    vscode.commands.registerCommand('producerTag.removeHook', async () => {
      const root = await pickRepo();
      if (!root) return;
      try {
        const res = await removeHook(watcher.gitPath, root);
        const msg = {
          removed: 'pre-push hook removed',
          absent: 'no pre-push hook to remove',
          'not-ours': 'the pre-push hook here was not installed by Producer Tag, left untouched',
        }[res.status];
        write(`${msg}: ${res.hookFile}`);
        void vscode.window.showInformationMessage(`Producer Tag: ${msg}.`);
      } catch (e) {
        void vscode.window.showErrorMessage(`Producer Tag: could not remove the hook: ${errMsg(e)}`);
      }
    }),

    vscode.commands.registerCommand('producerTag.showLog', () => log.show()),
  );

  write(`activated on ${process.platform}; source=${cfg.source}, trigger=${cfg.trigger}`);
}

export function deactivate(): void {
  // Disposables registered on the context clean everything up.
}
