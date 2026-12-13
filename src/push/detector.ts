/**
 * Pure push detection logic based on snapshots of a repository's HEAD as
 * reported by VS Code's built-in Git extension.
 *
 * The Git extension API does not expose a "push finished" event, but every
 * successful push of the current branch shows up the same way in the
 * repository state: HEAD stays on the same commit while the upstream catches
 * up, so `ahead` drops to 0 (or an upstream appears, for a first push with
 * `--set-upstream`). Commits, resets, checkouts and pulls all move HEAD or the
 * branch, so they are not mistaken for pushes.
 *
 * Because the Git extension also refreshes when refs change on disk, this
 * catches pushes made from the integrated terminal too, as long as the repo
 * is open in VS Code.
 */

export interface HeadSnapshot {
  /** Branch name, undefined when detached. */
  branch?: string;
  /** Commit hash HEAD points to. */
  commit?: string;
  /** e.g. "origin/main", undefined when the branch has no upstream. */
  upstream?: string;
  /** Commits ahead of the upstream, undefined without upstream. */
  ahead?: number;
}

export type PushKind = 'push' | 'publish';

export function detectPush(prev: HeadSnapshot | undefined, next: HeadSnapshot): PushKind | undefined {
  if (!prev) return undefined;
  if (!next.branch || !next.commit) return undefined;
  if (prev.branch !== next.branch || prev.commit !== next.commit) return undefined;

  if (!prev.upstream && next.upstream && next.ahead === 0) return 'publish';

  if (
    prev.upstream &&
    prev.upstream === next.upstream &&
    (prev.ahead ?? 0) > 0 &&
    next.ahead === 0
  ) {
    return 'push';
  }
  return undefined;
}

/**
 * When a commit and a push happen back to back (for example
 * `git commit -am x && git push` in a terminal), the Git extension may only
 * refresh once, after both, so the snapshots never show `ahead > 0` and
 * `detectPush` cannot tell the push from a pull or a reset. Git records the
 * cause of every remote-tracking ref update in its reflog, and a push is
 * logged as "update by push", so the last line of the upstream's reflog
 * settles it.
 */
export function lastReflogLine(content: string): string | undefined {
  const lines = content.split('\n').filter((l) => l.trim() !== '');
  return lines.length ? lines[lines.length - 1] : undefined;
}

export function isPushReflogLine(line: string | undefined): boolean {
  if (!line) return false;
  const tab = line.indexOf('\t');
  return tab >= 0 && line.slice(tab + 1).trim() === 'update by push';
}

/**
 * True when the upstream's reflog gained a new "update by push" entry since
 * `prevLine` was read. `prevLine` undefined means the reflog was not read
 * yet, so nothing is new.
 */
export function reflogShowsNewPush(prevLine: string | undefined | null, nextLine: string | undefined): boolean {
  if (prevLine === undefined) return false;
  return nextLine !== undefined && nextLine !== prevLine && isPushReflogLine(nextLine);
}

/**
 * Combines both signals for one state change. When the upstream has a
 * reflog it is the source of truth for pushes (each entry plays once, even if
 * the Git extension reports stale or merged states); the snapshot heuristic
 * covers repositories without one, and first pushes (`publish`).
 */
export function decidePush(
  snapshotKind: PushKind | undefined,
  reflog: { sameUpstream: boolean; prevLine: string | undefined | null; nextLine: string | undefined },
): PushKind | undefined {
  if (snapshotKind === 'publish') return 'publish';
  const hasReflog = reflog.sameUpstream && reflog.prevLine !== undefined && (reflog.prevLine !== null || reflog.nextLine !== undefined);
  if (!hasReflog) return snapshotKind;
  return reflogShowsNewPush(reflog.prevLine, reflog.nextLine) ? 'push' : undefined;
}

/** Rate limiter: at most one tag per `cooldownMs` (globally). */
export class Cooldown {
  private last = Number.NEGATIVE_INFINITY;

  constructor(private readonly now: () => number = Date.now) {}

  /** Returns true (and arms the cooldown) when a tag may play now. */
  tryAcquire(cooldownMs: number): boolean {
    const t = this.now();
    if (t - this.last < cooldownMs) return false;
    this.last = t;
    return true;
  }

  reset(): void {
    this.last = Number.NEGATIVE_INFINITY;
  }
}

/**
 * The same push can be reported twice (hook signal, then state change, or
 * the publish event plus the state change). This floor keeps a single push
 * from double-tagging even when the user sets the cooldown to 0.
 */
export const MIN_DEDUPE_MS = 2000;

export function effectiveCooldown(cooldownMs: number): number {
  return Math.max(cooldownMs, MIN_DEDUPE_MS);
}

/**
 * In "attempt" mode the pre-push hook signals a push before it reaches the
 * network, and the state change that confirms it arrives later (possibly
 * many seconds later on a slow connection). This remembers recent attempts
 * per repository so the confirmation does not play the tag a second time.
 */
export class AttemptTracker {
  private readonly attempts = new Map<string, number>();

  constructor(
    private readonly windowMs = 120_000,
    private readonly now: () => number = Date.now,
  ) {}

  markAttempt(repoRoot: string): void {
    this.attempts.set(normalizeRoot(repoRoot), this.now());
  }

  /** True if this success was already announced by a recent attempt. */
  consumeSuccess(repoRoot: string): boolean {
    const key = normalizeRoot(repoRoot);
    const t = this.attempts.get(key);
    if (t === undefined) return false;
    this.attempts.delete(key);
    return this.now() - t <= this.windowMs;
  }
}

function normalizeRoot(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}
