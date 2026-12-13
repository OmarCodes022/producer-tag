/**
 * Optional, opt-in, repo-local pre-push hook. It does not play audio itself
 * (that would need a player inside the hook); it only touches a signal file
 * inside the repository's git dir, which the extension watches. That keeps
 * the hook a few lines of POSIX sh that run identically on macOS, Linux and
 * Git for Windows, and it can never block or slow down a push.
 */
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

export const HOOK_MARKER = 'producer-tag:managed-hook';
export const SIGNAL_FILE = 'producer-tag-push';

export const HOOK_SNIPPET = [
  `# >>> producer-tag >>> (${HOOK_MARKER})`,
  'pt_git_dir=$(git rev-parse --absolute-git-dir 2>/dev/null) && \\',
  `  echo "$$ $(date +%s)" > "$pt_git_dir/${SIGNAL_FILE}" 2>/dev/null`,
  '# <<< producer-tag <<<',
].join('\n');

export const HOOK_SCRIPT = [
  '#!/bin/sh',
  '# Installed by the Producer Tag VS Code extension.',
  '# Tells the extension a push is starting so it can drop your tag.',
  '# Safe to delete; it never blocks a push. Remove it with the',
  '# "Producer Tag: Remove Pre-Push Hook from This Repository" command.',
  HOOK_SNIPPET,
  'exit 0',
  '',
].join('\n');

export function isManagedHook(content: string): boolean {
  return content.includes(HOOK_MARKER);
}

export type InstallPlan =
  | { action: 'create' }
  | { action: 'update' }
  | { action: 'conflict' };

/** Decides what to do given the current content of the hook file (if any). */
export function planInstall(existing: string | undefined): InstallPlan {
  if (existing === undefined || existing.trim() === '') return { action: 'create' };
  if (isManagedHook(existing)) return { action: 'update' };
  return { action: 'conflict' };
}

function git(gitPath: string, cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(gitPath, args, { cwd, windowsHide: true, timeout: 10_000 }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout.trim());
    });
  });
}

export async function gitDirOf(gitPath: string, repoRoot: string): Promise<string> {
  return git(gitPath, repoRoot, ['rev-parse', '--absolute-git-dir']);
}

/** Resolves a path inside the git dir (handles linked worktrees). */
export async function gitPathOf(gitPath: string, repoRoot: string, rel: string): Promise<string> {
  return path.resolve(repoRoot, await git(gitPath, repoRoot, ['rev-parse', '--git-path', rel]));
}

/** Respects core.hooksPath (husky and friends) and linked worktrees. */
export async function hookFileOf(gitPath: string, repoRoot: string): Promise<string> {
  const hooksDir = await git(gitPath, repoRoot, ['rev-parse', '--git-path', 'hooks']);
  return path.resolve(repoRoot, hooksDir, 'pre-push');
}

export type InstallResult =
  | { status: 'installed' | 'updated'; hookFile: string }
  | { status: 'conflict'; hookFile: string };

export async function installHook(gitPath: string, repoRoot: string): Promise<InstallResult> {
  const hookFile = await hookFileOf(gitPath, repoRoot);
  const existing = readIfExists(hookFile);
  const plan = planInstall(existing);
  if (plan.action === 'conflict') return { status: 'conflict', hookFile };
  await fs.promises.mkdir(path.dirname(hookFile), { recursive: true });
  await fs.promises.writeFile(hookFile, HOOK_SCRIPT, { encoding: 'utf8', mode: 0o755 });
  await fs.promises.chmod(hookFile, 0o755).catch(() => undefined);
  return { status: plan.action === 'create' ? 'installed' : 'updated', hookFile };
}

export type RemoveResult = { status: 'removed' | 'absent' | 'not-ours'; hookFile: string };

export async function removeHook(gitPath: string, repoRoot: string): Promise<RemoveResult> {
  const hookFile = await hookFileOf(gitPath, repoRoot);
  const existing = readIfExists(hookFile);
  if (existing === undefined) return { status: 'absent', hookFile };
  if (!isManagedHook(existing)) return { status: 'not-ours', hookFile };
  if (existing.trim() === HOOK_SCRIPT.trim()) {
    await fs.promises.unlink(hookFile);
  } else {
    // The user pasted our snippet into their own hook: strip just our block.
    await fs.promises.writeFile(hookFile, stripSnippet(existing), 'utf8');
  }
  return { status: 'removed', hookFile };
}

export function stripSnippet(content: string): string {
  return content.replace(/^# >>> producer-tag >>>[\s\S]*?^# <<< producer-tag <<<\n?/m, '');
}

function readIfExists(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}
