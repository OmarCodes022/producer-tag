/**
 * Wires the pure push detector to VS Code's built-in Git extension, plus a
 * watcher for the optional pre-push hook's signal file.
 */
import * as vscode from 'vscode';
import type { API, GitExtension, Repository } from '../git/git';
import { gitDirOf, SIGNAL_FILE } from './hook';
import { detectPush, HeadSnapshot, PushKind } from './detector';

export type PushListener = (event: { repoRoot: string; kind: PushKind | 'attempt' }) => void;

export class GitPushWatcher implements vscode.Disposable {
  private api: API | undefined;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly repos = new Map<string, { snapshot: HeadSnapshot; disposables: vscode.Disposable[] }>();

  constructor(
    private readonly onPush: PushListener,
    private readonly log: (msg: string) => void,
  ) {}

  get gitPath(): string {
    return this.api?.git.path || 'git';
  }

  get repositories(): Repository[] {
    return this.api?.repositories ?? [];
  }

  async start(): Promise<boolean> {
    const ext = vscode.extensions.getExtension<GitExtension>('vscode.git');
    if (!ext) {
      this.log('built-in Git extension not found; push detection is off');
      return false;
    }
    const gitExt = ext.isActive ? ext.exports : await ext.activate();
    if (!gitExt.enabled) {
      this.log('Git is disabled (git.enabled = false); waiting for it to be enabled');
      this.disposables.push(gitExt.onDidChangeEnablement((on) => on && this.attach(gitExt)));
      return false;
    }
    this.attach(gitExt);
    return true;
  }

  private attach(gitExt: GitExtension): void {
    if (this.api) return;
    const api = gitExt.getAPI(1);
    this.api = api;
    const init = () => {
      for (const repo of api.repositories) this.track(repo);
      this.log(`watching ${api.repositories.length} repositor${api.repositories.length === 1 ? 'y' : 'ies'}`);
    };
    if (api.state === 'initialized') init();
    this.disposables.push(
      api.onDidChangeState((s) => s === 'initialized' && init()),
      api.onDidOpenRepository((r) => this.track(r)),
      api.onDidCloseRepository((r) => this.untrack(r)),
    );
    if (api.onDidPublish) {
      this.disposables.push(
        api.onDidPublish((e) => this.onPush({ repoRoot: e.repository.rootUri.fsPath, kind: 'publish' })),
      );
    }
  }

  private track(repo: Repository): void {
    const key = repo.rootUri.toString();
    if (this.repos.has(key)) return;
    const entry = { snapshot: snapshotOf(repo), disposables: [] as vscode.Disposable[] };
    this.repos.set(key, entry);

    entry.disposables.push(
      repo.state.onDidChange(() => {
        const next = snapshotOf(repo);
        const kind = detectPush(entry.snapshot, next);
        entry.snapshot = next;
        if (kind) this.onPush({ repoRoot: repo.rootUri.fsPath, kind });
      }),
    );

    // Signal file written by the optional pre-push hook.
    gitDirOf(this.gitPath, repo.rootUri.fsPath)
      .then((gitDir) => {
        if (!this.repos.has(key)) return;
        const watcher = vscode.workspace.createFileSystemWatcher(
          new vscode.RelativePattern(vscode.Uri.file(gitDir), SIGNAL_FILE),
        );
        const fire = () => this.onPush({ repoRoot: repo.rootUri.fsPath, kind: 'attempt' });
        watcher.onDidCreate(fire);
        watcher.onDidChange(fire);
        entry.disposables.push(watcher);
      })
      .catch((e) => this.log(`could not resolve git dir for ${repo.rootUri.fsPath}: ${e}`));
  }

  private untrack(repo: Repository): void {
    const key = repo.rootUri.toString();
    const entry = this.repos.get(key);
    if (!entry) return;
    entry.disposables.forEach((d) => d.dispose());
    this.repos.delete(key);
  }

  dispose(): void {
    for (const entry of this.repos.values()) entry.disposables.forEach((d) => d.dispose());
    this.repos.clear();
    this.disposables.forEach((d) => d.dispose());
  }
}

export function snapshotOf(repo: Repository): HeadSnapshot {
  const head = repo.state.HEAD;
  return {
    branch: head?.name,
    commit: head?.commit,
    upstream: head?.upstream ? `${head.upstream.remote}/${head.upstream.name}` : undefined,
    ahead: head?.ahead,
  };
}
