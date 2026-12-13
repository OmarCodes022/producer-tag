/*
 * Minimal subset of the type definitions for VS Code's built-in Git extension
 * API (extensions/git/src/api/git.d.ts in microsoft/vscode, MIT licensed).
 * Only what Producer Tag uses is declared here.
 */
import { Event, Uri } from 'vscode';

export interface UpstreamRef {
  readonly remote: string;
  readonly name: string;
}

export interface Branch {
  readonly type: number;
  readonly name?: string;
  readonly commit?: string;
  readonly remote?: string;
  readonly upstream?: UpstreamRef;
  readonly ahead?: number;
  readonly behind?: number;
}

export interface RepositoryState {
  readonly HEAD: Branch | undefined;
  readonly onDidChange: Event<void>;
}

export interface Repository {
  readonly rootUri: Uri;
  readonly state: RepositoryState;
}

export interface PublishEvent {
  repository: Repository;
  branch?: string;
}

export interface Git {
  readonly path: string;
}

export type APIState = 'uninitialized' | 'initialized';

export interface API {
  readonly state: APIState;
  readonly onDidChangeState: Event<APIState>;
  readonly onDidPublish?: Event<PublishEvent>;
  readonly git: Git;
  readonly repositories: Repository[];
  readonly onDidOpenRepository: Event<Repository>;
  readonly onDidCloseRepository: Event<Repository>;
}

export interface GitExtension {
  readonly enabled: boolean;
  readonly onDidChangeEnablement: Event<boolean>;
  getAPI(version: 1): API;
}
