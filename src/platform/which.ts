/**
 * Cross-platform executable lookup on PATH (a tiny `which`), with the file
 * system check injected so the logic is unit testable.
 */
import * as fs from 'fs';
import * as path from 'path';

export interface WhichEnv {
  platform: NodeJS.Platform;
  PATH?: string;
  PATHEXT?: string;
  /** Returns true when `file` exists and is executable. */
  isExecutable: (file: string) => boolean;
}

export function which(command: string, env: WhichEnv): string | undefined {
  const isWin = env.platform === 'win32';
  const pathMod = isWin ? path.win32 : path.posix;
  const sep = isWin ? ';' : ':';
  const exts = isWin
    ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : [''];

  const candidates = (name: string) => {
    if (!isWin) return [name];
    const lower = name.toLowerCase();
    // Already has an executable extension: try it as is first.
    const hasExt = exts.some((e) => lower.endsWith(e.toLowerCase()));
    return hasExt ? [name, ...exts.map((e) => name + e)] : exts.map((e) => name + e);
  };

  if (command.includes('/') || (isWin && command.includes('\\'))) {
    return candidates(command).find((c) => env.isExecutable(c));
  }

  for (const dir of (env.PATH || '').split(sep)) {
    if (!dir) continue;
    const cleanDir = dir.replace(/^"(.*)"$/, '$1');
    for (const c of candidates(command)) {
      const full = pathMod.join(cleanDir, c);
      if (env.isExecutable(full)) return full;
    }
  }
  return undefined;
}

/** Real file system check used at runtime. */
export function isExecutableFile(file: string): boolean {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return false;
    if (process.platform === 'win32') return true;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Convenience: `which` against the current process environment. */
export function whichNow(command: string): string | undefined {
  return which(command, {
    platform: process.platform,
    PATH: process.env.PATH ?? process.env.Path,
    PATHEXT: process.env.PATHEXT,
    isExecutable: isExecutableFile,
  });
}
