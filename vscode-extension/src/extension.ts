import * as vscode from 'vscode';
import { execFile } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

const execFileP = promisify(execFile);

const STYLES = ['metro', 'chop', 'khaled'] as const;
type Style = typeof STYLES[number];

const stateDir = path.join(os.homedir(), '.producer-tag');

async function readState() {
  const read = async (f: string) => {
    try { return (await fs.readFile(path.join(stateDir, f), 'utf8')).trim(); }
    catch { return ''; }
  };
  return {
    phrase: await read('phrase'),
    style: (await read('style')) || 'metro',
    voice: await read('voice'),
  };
}

function cliPath(): string {
  return vscode.workspace.getConfiguration('producerTag').get<string>('cliPath') || 'producer-tag';
}

async function runCli(args: string[]): Promise<string> {
  const { stdout } = await execFileP(cliPath(), args);
  return stdout;
}

async function ensureCliAvailable(): Promise<boolean> {
  try {
    await execFileP(cliPath(), ['help']);
    return true;
  } catch {
    const pick = await vscode.window.showErrorMessage(
      `producer-tag CLI not found at "${cliPath()}". Install it first, or set producerTag.cliPath.`,
      'Open Settings', 'View README'
    );
    if (pick === 'Open Settings') {
      vscode.commands.executeCommand('workbench.action.openSettings', 'producerTag');
    } else if (pick === 'View README') {
      vscode.env.openExternal(vscode.Uri.parse('https://github.com/omarCode0822/producer-tag'));
    }
    return false;
  }
}

function wrapError(fn: () => Promise<void>) {
  return async () => {
    try { await fn(); }
    catch (e: any) { vscode.window.showErrorMessage(`producer-tag: ${e.message ?? e}`); }
  };
}

export async function activate(ctx: vscode.ExtensionContext) {
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  status.command = 'producerTag.play';
  ctx.subscriptions.push(status);

  const refresh = async () => {
    const showBar = vscode.workspace.getConfiguration('producerTag').get<boolean>('showStatusBar', true);
    if (!showBar) { status.hide(); return; }
    const { style, phrase } = await readState();
    status.text = `$(megaphone) ${style}`;
    status.tooltip = phrase
      ? `producer-tag: "${phrase}"\nclick to preview`
      : 'producer-tag (not set) — click to preview';
    status.show();
  };

  await refresh();

  ctx.subscriptions.push(
    vscode.commands.registerCommand('producerTag.play', wrapError(async () => {
      if (!(await ensureCliAvailable())) return;
      await runCli(['play']);
    })),

    vscode.commands.registerCommand('producerTag.setPhrase', wrapError(async () => {
      if (!(await ensureCliAvailable())) return;
      const { phrase } = await readState();
      const next = await vscode.window.showInputBox({
        prompt: 'New tag phrase',
        value: phrase,
        placeHolder: "if young omar don't trust you",
      });
      if (!next) return;
      await runCli(['set', next]);
      await refresh();
      vscode.window.showInformationMessage(`tag set: ${next}`);
    })),

    vscode.commands.registerCommand('producerTag.restyle', wrapError(async () => {
      if (!(await ensureCliAvailable())) return;
      const pick = await vscode.window.showQuickPick(
        STYLES.map(s => ({
          label: s,
          description:
            s === 'metro'  ? 'dark, pitched-down, big reverb' :
            s === 'chop'   ? 'chipmunk / drill' :
                             'hype, compressed, shouty',
        })),
        { placeHolder: 'Pick a style' }
      );
      if (!pick) return;
      await runCli(['restyle', pick.label]);
      await refresh();
      vscode.window.showInformationMessage(`style: ${pick.label}`);
    })),

    vscode.commands.registerCommand('producerTag.install', wrapError(async () => {
      if (!(await ensureCliAvailable())) return;
      const out = await runCli(['install']);
      await refresh();
      vscode.window.showInformationMessage(out.trim().split('\n').pop() || 'installed');
    })),

    vscode.commands.registerCommand('producerTag.uninstall', wrapError(async () => {
      if (!(await ensureCliAvailable())) return;
      const out = await runCli(['uninstall']);
      await refresh();
      vscode.window.showInformationMessage(out.trim());
    })),

    vscode.commands.registerCommand('producerTag.status', wrapError(async () => {
      if (!(await ensureCliAvailable())) return;
      const out = await runCli(['status']);
      const ch = vscode.window.createOutputChannel('Producer Tag');
      ch.clear();
      ch.appendLine(out);
      ch.show(true);
    })),

    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('producerTag')) refresh();
    }),

    vscode.window.onDidChangeWindowState(s => { if (s.focused) refresh(); }),
  );
}

export function deactivate() {}
