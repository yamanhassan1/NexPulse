// Source control client. All Git operations go through the authenticated
// gateway to the project-scoped Git layer; no Git logic is duplicated here.
import { apiRequest } from "./apiClient";

export interface GitStatusEntry {
  path: string;
  status: string;
  code?: string;
}

export interface GitStatus {
  initialized: boolean;
  clean: boolean;
  branch: string;
  ahead?: number;
  behind?: number;
  staged: GitStatusEntry[];
  unstaged: GitStatusEntry[];
  untracked: GitStatusEntry[];
  conflicted: GitStatusEntry[];
}

export interface GitCommit {
  hash: string;
  shortHash: string;
  author: string;
  timestamp: number;
  subject: string;
}

export interface GitBranch {
  name: string;
  current: boolean;
}

const base = (projectId: string) => `/api/file/git/${projectId}`;

export const getGitStatus = (projectId: string) =>
  apiRequest<GitStatus>(`${base(projectId)}/status`);

export const initGitRepo = (projectId: string) =>
  apiRequest<{ initialized: boolean }>(`${base(projectId)}/init`, { method: "POST" });

export const stageGitPaths = (projectId: string, paths: string[]) =>
  apiRequest<{ staged: string[] }>(`${base(projectId)}/stage`, {
    method: "POST",
    body: { paths },
  });

export const unstageGitPaths = (projectId: string, paths: string[]) =>
  apiRequest<{ unstaged: string[] }>(`${base(projectId)}/unstage`, {
    method: "POST",
    body: { paths },
  });

export const commitGitChanges = (projectId: string, message: string) =>
  apiRequest<{ committed: boolean; hash: string; branch: string }>(
    `${base(projectId)}/commit`,
    { method: "POST", body: { message } },
  );

export const getGitHistory = (projectId: string) =>
  apiRequest<{ commits: GitCommit[] }>(`${base(projectId)}/history`);

export const getGitBranches = (projectId: string) =>
  apiRequest<{ branches: GitBranch[] }>(`${base(projectId)}/branches`);

export const createGitBranch = (projectId: string, name: string) =>
  apiRequest<{ created: string }>(`${base(projectId)}/branches`, {
    method: "POST",
    body: { name },
  });

export const deleteGitBranch = (projectId: string, name: string) =>
  apiRequest<{ deleted: string }>(
    `${base(projectId)}/branches/${encodeURIComponent(name)}`,
    { method: "DELETE" },
  );

export const checkoutGitBranch = (projectId: string, branch: string) =>
  apiRequest<{ branch: string; created: number; updated: number; deleted: number }>(
    `${base(projectId)}/checkout`,
    { method: "POST", body: { branch } },
  );

export const mergeGitBranch = (projectId: string, branch: string) =>
  apiRequest<{ merged: boolean; conflicts: string[]; branch?: string }>(
    `${base(projectId)}/merge`,
    { method: "POST", body: { branch } },
  );

export const abortGitMerge = (projectId: string) =>
  apiRequest<{ aborted: boolean }>(`${base(projectId)}/merge/abort`, {
    method: "POST",
  });

export const resolveGitConflict = (
  projectId: string,
  filePath: string,
  strategy: "ours" | "theirs" | "both",
) =>
  apiRequest<{ resolved: string; strategy: string; remainingConflicts: number }>(
    `${base(projectId)}/conflicts/resolve`,
    { method: "POST", body: { path: filePath, strategy } },
  );

export interface GitRemote {
  name: string;
  url: string;
}

export const getGitRemotes = (projectId: string) =>
  apiRequest<{ remotes: GitRemote[] }>(`${base(projectId)}/remotes`);

export const setGitRemote = (projectId: string, name: string, url: string) =>
  apiRequest<{ remote: GitRemote }>(`${base(projectId)}/remotes`, {
    method: "POST",
    body: { name, url },
  });

export const deleteGitRemote = (projectId: string, name: string) =>
  apiRequest<{ removed: string }>(
    `${base(projectId)}/remotes/${encodeURIComponent(name)}`,
    { method: "DELETE" },
  );

export const fetchGitRemote = (projectId: string, remote: string) =>
  apiRequest<{ fetched: string }>(`${base(projectId)}/fetch`, {
    method: "POST",
    body: { remote },
  });

export const pushGitRemote = (projectId: string, remote: string) =>
  apiRequest<{ pushed: string; branch: string }>(`${base(projectId)}/push`, {
    method: "POST",
    body: { remote },
  });

export const pullGitRemote = (projectId: string, remote: string) =>
  apiRequest<{ pulled: string; branch: string }>(`${base(projectId)}/pull`, {
    method: "POST",
    body: { remote },
  });

export const getGitDiff = (projectId: string, filePath: string, staged: boolean) =>
  apiRequest<{ diff: string; truncated: boolean }>(
    `${base(projectId)}/diff?path=${encodeURIComponent(filePath)}&staged=${staged}`,
  );
