// Real Git source control for NexPulse projects.
//
// Canonical project files live in MongoDB. For each Git operation the current
// tree is materialized into an isolated work directory and the persistent
// repository metadata lives beside it (never inside the project files):
//
//   <NEXPULSE_GIT_ROOT>/<projectId>/work   materialized working tree
//   <NEXPULSE_GIT_ROOT>/<projectId>/.git   persistent repository
//
// Every command runs through execFile (no shell) with server-built arguments,
// a per-project lock and a timeout. Clients can only address paths that exist
// inside the materialized project tree.
import { execFile } from "node:child_process";
import dns from "node:dns";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import File from "../models/file.model.js";
import {
  getUserId,
  isValidObjectId,
} from "../../../../shared/src/http/controllerHelpers.js";
import {
  combineConflictSides,
  isPlausibleBranchName,
  normalizeRepoPath,
  normalizeRepoPaths,
  parseBranches,
  parseCommitLog,
  parsePorcelainStatus,
  resolvePublicHost,
  truncateDiff,
  validateRemoteUrlInput,
} from "../utils/gitUtils.js";

const MAX_MESSAGE_LENGTH = 2000;
const MAX_DIFF_CHARS = 400000;
const GIT_TIMEOUT_MS = Number(process.env.NEXPULSE_GIT_TIMEOUT_MS || 20000);
const GIT_MAX_BUFFER = 8 * 1024 * 1024;
const MAX_REPO_FILES = 5000;

const gitRoot = () =>
  process.env.NEXPULSE_GIT_ROOT || path.join(os.homedir(), ".nexpulse", "git");

const locks = new Map();

/** Serializes Git operations per project so index writes cannot interleave. */
const withProjectLock = (projectId, fn) => {
  const previous = locks.get(projectId) || Promise.resolve();
  const next = previous.then(fn, fn);
  locks.set(
    projectId,
    next.catch(() => {}),
  );
  return next;
};

const repoPaths = (projectId) => {
  const base = path.join(gitRoot(), String(projectId));
  return {
    base,
    gitDir: path.join(base, ".git"),
    workDir: path.join(base, "work"),
    homeDir: path.join(base, "home"),
  };
};

const repoExists = async (projectId) => {
  try {
    await fsp.access(repoPaths(projectId).gitDir);
    return true;
  } catch {
    return false;
  }
};

const runGit = (projectId, args, { allowFailure = false, env = {} } = {}) =>
  new Promise((resolve, reject) => {
    const { gitDir, workDir, homeDir } = repoPaths(projectId);
    execFile(
      "git",
      ["--git-dir", gitDir, "--work-tree", workDir, ...args],
      {
        cwd: workDir,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: GIT_MAX_BUFFER,
        windowsHide: true,
        env: {
          ...process.env,
          ...env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_CONFIG_NOSYSTEM: "1",
          HOME: homeDir,
          XDG_CONFIG_HOME: homeDir,
        },
      },
      (error, stdout, stderr) => {
        if (error && !allowFailure) {
          const failure = new Error("Git operation failed");
          failure.gitStderr = String(stderr || "").slice(0, 2000);
          failure.status = 409;
          reject(failure);
          return;
        }
        resolve({
          code: error ? Number(error.code) || 1 : 0,
          stdout: String(stdout || ""),
          stderr: String(stderr || ""),
        });
      },
    );
  });

const getProjectContext = async (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return null;
  const projectId = String(req.params.projectId || "");
  if (!isValidObjectId(projectId) || !isValidObjectId(userId)) {
    res.status(400).json({ message: "Invalid project id" });
    return null;
  }
  const owned = await File.exists({ projectId, owner: userId, isDeleted: false });
  if (!owned) {
    res.status(404).json({ message: "Project not found" });
    return null;
  }
  return { userId, projectId };
};

/** Rebuilds the isolated working tree from the canonical project files. */
const prepareWorkTree = async (projectId, userId) => {
  const nodes = await File.find({ projectId, owner: userId, isDeleted: false })
    .select("_id name parentId type content encoding")
    .limit(MAX_REPO_FILES + 1)
    .lean();
  if (nodes.length > MAX_REPO_FILES) {
    const error = new Error("Project is too large for source control");
    error.status = 413;
    throw error;
  }

  const { workDir } = repoPaths(projectId);
  await fsp.rm(workDir, { recursive: true, force: true });
  await fsp.mkdir(workDir, { recursive: true });

  const byId = new Map(nodes.map((node) => [String(node._id), node]));
  for (const node of nodes) {
    if (node.type !== "file") continue;
    const segments = [];
    let current = node;
    let guard = 0;
    while (current.parentId && guard < 1000) {
      const parent = byId.get(String(current.parentId));
      if (!parent) break;
      // The project root folder is the repository root, not a subdirectory.
      if (parent.parentId) segments.unshift(parent.name);
      current = parent;
      guard += 1;
    }
    segments.push(node.name);
    const safe = segments.every(
      (segment) =>
        segment &&
        segment !== "." &&
        segment !== ".." &&
        segment.toLowerCase() !== ".git" &&
        !/[/\\\0]/.test(segment),
    );
    if (!safe) continue;
    const target = path.resolve(workDir, ...segments);
    if (!target.startsWith(workDir + path.sep)) continue;
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const data =
      node.encoding === "base64"
        ? Buffer.from(node.content || "", "base64")
        : Buffer.from(node.content || "", "utf8");
    await fsp.writeFile(target, data);
  }
  return workDir;
};

const ensureRepo = async (projectId) => {
  const { gitDir, homeDir } = repoPaths(projectId);
  await fsp.mkdir(homeDir, { recursive: true });
  if (await repoExists(projectId)) return;
  await fsp.mkdir(path.dirname(gitDir), { recursive: true });
  await runGit(projectId, ["init", "--initial-branch=main"]);
  await runGit(projectId, ["config", "user.name", "NexPulse"]);
  await runGit(projectId, ["config", "user.email", "nexpulse@local"]);
  // Project files must never be able to provide executable Git hooks.
  await runGit(projectId, ["config", "core.hooksPath", path.join(repoPaths(projectId).base, "no-hooks")]);
  await runGit(projectId, ["config", "core.autocrlf", "false"]);
};

const readStatus = async (projectId) => {
  const { stdout } = await runGit(projectId, [
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
    "--branch",
  ]);
  return parsePorcelainStatus(stdout);
};

const fail = (res, error) => {
  const status = Number(error?.status) || 500;
  const message =
    typeof error?.clientMessage === "string"
      ? error.clientMessage
      : status === 413
        ? "Project is too large for source control"
        : status === 400
          ? error.message || "Invalid source control request"
          : status === 404
            ? "Project not found"
            : status === 409
              ? "Git operation could not be completed. Check the repository state."
              : "Source control is unavailable right now.";
  return res.status(status).json({ message });
};

export const getGitStatus = async (req, res) => {
  const context = await getProjectContext(req, res);
  if (!context) return;
  try {
    const result = await withProjectLock(context.projectId, async () => {
      await prepareWorkTree(context.projectId, context.userId);
      if (!(await repoExists(context.projectId))) {
        return { initialized: false, clean: true, branch: "", staged: [], unstaged: [], untracked: [], conflicted: [] };
      }
      const status = await readStatus(context.projectId);
      return { initialized: true, ...status };
    });
    res.json(result);
  } catch (error) {
    fail(res, error);
  }
};

export const getGitDiff = async (req, res) => {
  const context = await getProjectContext(req, res);
  if (!context) return;
  const filePath = req.query.path ? normalizeRepoPath(req.query.path) : null;
  if (req.query.path && !filePath) {
    return res.status(400).json({ message: "Invalid file path" });
  }
  const staged = req.query.staged === "true";
  try {
    const result = await withProjectLock(context.projectId, async () => {
      await prepareWorkTree(context.projectId, context.userId);
      if (!(await repoExists(context.projectId))) {
        return { diff: "", truncated: false };
      }
      const args = ["diff", "--no-color", "--no-ext-diff"];
      if (staged) args.push("--cached");
      if (filePath) args.push("--", filePath);
      const { stdout } = await runGit(context.projectId, args);
      return truncateDiff(stdout, MAX_DIFF_CHARS);
    });
    res.json(result);
  } catch (error) {
    fail(res, error);
  }
};

export const initGitRepo = async (req, res) => {
  const context = await getProjectContext(req, res);
  if (!context) return;
  try {
    await withProjectLock(context.projectId, async () => {
      await prepareWorkTree(context.projectId, context.userId);
      await ensureRepo(context.projectId);
    });
    res.json({ initialized: true });
  } catch (error) {
    fail(res, error);
  }
};

const mutate = (handler) => async (req, res) => {
  const context = await getProjectContext(req, res);
  if (!context) return;
  try {
    const result = await withProjectLock(context.projectId, async () => {
      await prepareWorkTree(context.projectId, context.userId);
      if (!(await repoExists(context.projectId))) {
        const error = new Error("Repository not initialized");
        error.status = 409;
        throw error;
      }
      return handler(context, req);
    });
    res.json(result);
  } catch (error) {
    fail(res, error);
  }
};

export const stageGitPaths = mutate(async ({ projectId }, req) => {
  const paths = normalizeRepoPaths(req.body?.paths);
  if (!paths) {
    const error = new Error("Valid file paths are required");
    error.status = 400;
    throw error;
  }
  await runGit(projectId, ["add", "-A", "--", ...paths]);
  return { staged: paths };
});

export const unstageGitPaths = mutate(async ({ projectId }, req) => {
  const paths = normalizeRepoPaths(req.body?.paths);
  if (!paths) {
    const error = new Error("Valid file paths are required");
    error.status = 400;
    throw error;
  }
  const reset = await runGit(projectId, ["reset", "--", ...paths], { allowFailure: true });
  if (reset.code !== 0) {
    // Repository without any commit yet: drop the entries from the index.
    await runGit(projectId, ["rm", "--cached", "-r", "--", ...paths], { allowFailure: true });
  }
  return { unstaged: paths };
});

export const commitGitChanges = mutate(async ({ projectId }, req) => {
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!message || message.length > MAX_MESSAGE_LENGTH) {
    const error = new Error("A commit message is required");
    error.status = 400;
    throw error;
  }
  const status = await readStatus(projectId);
  if (status.conflicted.length > 0) {
    const error = new Error("Unresolved conflicts");
    error.status = 409;
    error.clientMessage = "Resolve every conflict before committing";
    throw error;
  }
  if (status.staged.length === 0) {
    const error = new Error("Nothing staged to commit");
    error.status = 409;
    throw error;
  }
  await runGit(projectId, ["commit", "-m", message]);
  const { stdout } = await runGit(projectId, ["rev-parse", "HEAD"]);
  return { committed: true, hash: stdout.trim(), branch: status.branch };
});

export const getGitHistory = async (req, res) => {
  const context = await getProjectContext(req, res);
  if (!context) return;
  try {
    const result = await withProjectLock(context.projectId, async () => {
      await prepareWorkTree(context.projectId, context.userId);
      if (!(await repoExists(context.projectId))) return { commits: [] };
      const { stdout } = await runGit(
        context.projectId,
        ["log", "-n", "50", "--pretty=format:%H%x1f%an%x1f%at%x1f%s"],
        { allowFailure: true },
      );
      return { commits: parseCommitLog(stdout) };
    });
    res.json(result);
  } catch (error) {
    fail(res, error);
  }
};

export const getGitBranches = async (req, res) => {
  const context = await getProjectContext(req, res);
  if (!context) return;
  try {
    const result = await withProjectLock(context.projectId, async () => {
      await prepareWorkTree(context.projectId, context.userId);
      if (!(await repoExists(context.projectId))) return { branches: [] };
      const { stdout } = await runGit(context.projectId, [
        "branch",
        "--format=%(refname:short)%09%(HEAD)",
      ]);
      return { branches: parseBranches(stdout) };
    });
    res.json(result);
  } catch (error) {
    fail(res, error);
  }
};

export const createGitBranch = mutate(async ({ projectId }, req) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!isPlausibleBranchName(name)) {
    const error = new Error("Invalid branch name");
    error.status = 400;
    throw error;
  }
  const check = await runGit(projectId, ["check-ref-format", "--branch", name], {
    allowFailure: true,
  });
  if (check.code !== 0) {
    const error = new Error("Invalid branch name");
    error.status = 400;
    throw error;
  }
  await runGit(projectId, ["branch", name]);
  return { created: name };
});

export const deleteGitBranch = mutate(async ({ projectId }, req) => {
  const name = String(req.params.branchName || "");
  if (!isPlausibleBranchName(name)) {
    const error = new Error("Invalid branch name");
    error.status = 400;
    throw error;
  }
  // `-d` refuses to delete an unmerged branch; Git also refuses the current one.
  await runGit(projectId, ["branch", "-d", name]);
  return { deleted: name };
});

const buildDbPathMap = (nodes) => {
  const byId = new Map(nodes.map((node) => [String(node._id), node]));
  const byPath = new Map();
  const pathOf = (node) => {
    const segments = [node.name];
    let current = node;
    let guard = 0;
    while (current.parentId && guard < 1000) {
      const parent = byId.get(String(current.parentId));
      if (!parent) break;
      if (parent.parentId) segments.unshift(parent.name);
      current = parent;
      guard += 1;
    }
    return segments.join("/");
  };
  for (const node of nodes) byPath.set(pathOf(node), node);
  return byPath;
};

const walkWorkTree = async (dir, prefix = "", out = []) => {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === ".git") continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkWorkTree(full, relative, out);
    } else if (entry.isFile()) {
      out.push(relative);
    }
    if (out.length > MAX_REPO_FILES) {
      const error = new Error("Project is too large for source control");
      error.status = 413;
      throw error;
    }
  }
  return out;
};

/** Writes the checked-out tree back into the canonical MongoDB project. */
const mirrorWorkTreeToDb = async (projectId, userId) => {
  const { workDir } = repoPaths(projectId);
  const all = await File.find({ projectId, owner: userId }).lean();
  const active = all.filter((node) => !node.isDeleted);
  const byPath = buildDbPathMap(active);
  const rootFolder = active.find((node) => node.type === "folder" && !node.parentId) || null;
  const workFiles = await walkWorkTree(workDir);
  const workSet = new Set(workFiles);
  const batchId = `checkout-${Date.now()}`;
  let created = 0;
  let updated = 0;
  let deleted = 0;

  const folderIdFor = async (segments) => {
    let parentId = rootFolder?._id ?? null;
    let currentPath = "";
    for (const segment of segments) {
      currentPath = currentPath ? `${currentPath}/${segment}` : segment;
      const existing = byPath.get(currentPath);
      if (existing && existing.type === "folder") {
        parentId = existing._id;
        continue;
      }
      const folder = await File.create({
        owner: userId,
        projectId,
        parentId,
        name: segment,
        type: "folder",
      });
      byPath.set(currentPath, folder.toObject());
      parentId = folder._id;
    }
    return parentId;
  };

  for (const relative of workFiles) {
    const segments = relative.split("/");
    const name = segments.pop();
    const buffer = await fsp.readFile(path.resolve(workDir, ...relative.split("/")));
    const existing = byPath.get(relative);
    if (existing && existing.type === "file") {
      const currentBytes =
        existing.encoding === "base64"
          ? Buffer.from(existing.content || "", "base64")
          : Buffer.from(existing.content || "", "utf8");
      if (!currentBytes.equals(buffer)) {
        const keepBase64 = existing.encoding === "base64" || buffer.includes(0);
        await File.updateOne(
          { _id: existing._id, owner: userId, projectId },
          {
            $set: {
              content: keepBase64 ? buffer.toString("base64") : buffer.toString("utf8"),
              encoding: keepBase64 ? "base64" : "utf8",
              size: buffer.length,
            },
          },
        );
        updated += 1;
      }
      continue;
    }
    const parentId = await folderIdFor(segments);
    const extension = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
    const isBinary = buffer.includes(0);
    await File.create({
      owner: userId,
      projectId,
      parentId,
      name,
      type: "file",
      extension,
      language: "plaintext",
      content: isBinary ? buffer.toString("base64") : buffer.toString("utf8"),
      encoding: isBinary ? "base64" : "utf8",
      size: buffer.length,
    });
    created += 1;
  }

  for (const [relative, node] of byPath) {
    if (node.type !== "file" || node.isDeleted || workSet.has(relative)) continue;
    await File.updateOne(
      { _id: node._id },
      { $set: { isDeleted: true, deletedAt: new Date(), deletedBatch: batchId } },
    );
    deleted += 1;
  }

  return { created, updated, deleted };
};

/** Restores every file document exactly as it was before a failed checkout. */
const restoreSnapshot = async (projectId, userId, snapshot) => {
  const ids = new Set(snapshot.map((node) => String(node._id)));
  const current = await File.find({ projectId, owner: userId }).select("_id").lean();
  const extra = current.filter((node) => !ids.has(String(node._id))).map((node) => node._id);
  if (extra.length) await File.deleteMany({ _id: { $in: extra } });
  for (const node of snapshot) {
    const { _id, ...fields } = node;
    await File.updateOne({ _id }, { $set: fields }, { upsert: true });
  }
};

export const checkoutGitBranch = mutate(async ({ projectId, userId }, req) => {
  const branch = typeof req.body?.branch === "string" ? req.body.branch.trim() : "";
  if (!isPlausibleBranchName(branch)) {
    const error = new Error("Invalid branch name");
    error.status = 400;
    throw error;
  }
  const listing = await runGit(projectId, ["branch", "--format=%(refname:short)"]);
  const names = listing.stdout.split("\n").map((name) => name.trim()).filter(Boolean);
  if (!names.includes(branch)) {
    const error = new Error("Branch not found");
    error.status = 404;
    error.clientMessage = "Branch not found";
    throw error;
  }
  const status = await readStatus(projectId);
  if (!status.clean) {
    const error = new Error("Working tree is not clean");
    error.status = 409;
    error.clientMessage = "Commit or discard your changes before switching branches";
    throw error;
  }

  const snapshot = await File.find({ projectId, owner: userId }).lean();
  // Keep working-tree bytes identical to the stored content (no CRLF rewrite).
  await runGit(projectId, ["config", "core.autocrlf", "false"]);
  await runGit(projectId, ["checkout", branch]);
  try {
    const summary = await mirrorWorkTreeToDb(projectId, userId);
    return { branch, ...summary };
  } catch (error) {
    await restoreSnapshot(projectId, userId, snapshot);
    throw error;
  }
});

const requireCleanTree = async (projectId) => {
  const status = await readStatus(projectId);
  if (!status.clean) {
    const error = new Error("Working tree is not clean");
    error.status = 409;
    error.clientMessage = "Commit or discard your changes first";
    throw error;
  }
};

const requireExistingBranch = async (projectId, branch) => {
  if (!isPlausibleBranchName(branch)) {
    const error = new Error("Invalid branch name");
    error.status = 400;
    throw error;
  }
  const listing = await runGit(projectId, ["branch", "--format=%(refname:short)"]);
  const names = listing.stdout.split("\n").map((name) => name.trim()).filter(Boolean);
  if (!names.includes(branch)) {
    const error = new Error("Branch not found");
    error.status = 404;
    error.clientMessage = "Branch not found";
    throw error;
  }
};

/**
 * Merges a branch into the current one. Conflicts are intentionally mirrored
 * into the project files (with conflict markers) so they can be resolved in
 * the editor, then staged and committed through the normal endpoints.
 */
export const mergeGitBranch = mutate(async ({ projectId, userId }, req) => {
  const branch = typeof req.body?.branch === "string" ? req.body.branch.trim() : "";
  await requireExistingBranch(projectId, branch);
  await requireCleanTree(projectId);

  const snapshot = await File.find({ projectId, owner: userId }).lean();
  await runGit(projectId, ["config", "core.autocrlf", "false"]);
  const outcome = await runGit(projectId, ["merge", "--no-ff", "--no-edit", branch], {
    allowFailure: true,
  });

  let summary;
  try {
    summary = await mirrorWorkTreeToDb(projectId, userId);
  } catch (error) {
    await restoreSnapshot(projectId, userId, snapshot);
    throw error;
  }

  if (outcome.code !== 0) {
    const status = await readStatus(projectId);
    const conflicts = status.conflicted.map((entry) => entry.path);
    if (conflicts.length === 0) {
      await runGit(projectId, ["merge", "--abort"], { allowFailure: true });
      await restoreSnapshot(projectId, userId, snapshot);
      const error = new Error("Merge failed");
      error.status = 409;
      error.clientMessage = "Merge could not be completed";
      throw error;
    }
    return { merged: false, conflicts, files: summary };
  }

  const status = await readStatus(projectId);
  return { merged: true, conflicts: [], branch: status.branch, files: summary };
});

export const abortGitMerge = mutate(async ({ projectId, userId }) => {
  const result = await runGit(projectId, ["merge", "--abort"], { allowFailure: true });
  if (result.code !== 0) {
    const error = new Error("No merge in progress");
    error.status = 409;
    error.clientMessage = "No merge is in progress";
    throw error;
  }
  const summary = await mirrorWorkTreeToDb(projectId, userId);
  return { aborted: true, files: summary };
});

const REMOTE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/;
const devRemoteRoot = () =>
  process.env.NEXPULSE_GIT_REMOTE_ROOT ||
  path.join(os.tmpdir(), "nexpulse-git-remotes");

const validateRemoteUrl = (value) =>
  validateRemoteUrlInput(value, {
    isProduction: process.env.NODE_ENV === "production",
    devRemoteRoot: devRemoteRoot(),
  });

// Re-resolved at connection time: DNS can change after a remote is saved.
const assertRemoteHost = async (url) => {
  if (!/^https:\/\//i.test(String(url || ""))) return;
  const hostname = new URL(url).hostname;
  const ok = await resolvePublicHost(hostname, (host) =>
    dns.promises.lookup(host, { all: true, verbatim: true }),
  );
  if (!ok) {
    const error = new Error("Remote host is not allowed");
    error.status = 400;
    error.clientMessage = "Remote host is not allowed";
    throw error;
  }
};

const validateRemoteName = (value) => {
  const name = String(value || "").trim();
  return REMOTE_NAME_RE.test(name) ? name : null;
};

const requireRemote = async (projectId, name) => {
  const remote = validateRemoteName(name);
  if (!remote) {
    const error = new Error("Invalid remote name");
    error.status = 400;
    throw error;
  }
  const listing = await runGit(projectId, ["remote"]);
  const names = listing.stdout.split("\n").map((entry) => entry.trim()).filter(Boolean);
  if (!names.includes(remote)) {
    const error = new Error("Remote not found");
    error.status = 404;
    error.clientMessage = "Remote not found";
    throw error;
  }
  return remote;
};

// The token stays in the environment; only the helper command (which reads
// $NEXPULSE_GIT_TOKEN at runtime) is passed to Git, so it never appears in
// process arguments or logs.
const credentialArgs = () =>
  process.env.NEXPULSE_GIT_TOKEN
    ? [
        "-c",
        "credential.helper=!f() { echo username=x-access-token; echo password=$NEXPULSE_GIT_TOKEN; }; f",
      ]
    : [];

// Remote operations never follow redirects or use an inherited proxy, which
// would otherwise allow an SSRF pivot after DNS validation.
const proxyEnvCleared = {
  http_proxy: "",
  https_proxy: "",
  all_proxy: "",
  HTTP_PROXY: "",
  HTTPS_PROXY: "",
  ALL_PROXY: "",
};

const remoteSafetyArgs = () => [
  "-c",
  "http.followRedirects=false",
  "-c",
  "http.proxy=",
  ...credentialArgs(),
];

/** Re-validates the stored remote URL at connection time (DNS may have changed). */
const assertStoredRemoteSafe = async (projectId, remote) => {
  const { stdout } = await runGit(projectId, ["remote", "get-url", remote], {
    allowFailure: true,
  });
  const url = stdout.trim();
  const validated = validateRemoteUrl(url);
  if (!validated) {
    const error = new Error("Stored remote URL is not allowed");
    error.status = 400;
    error.clientMessage = "Stored remote URL is not allowed; update it before connecting";
    throw error;
  }
  await assertRemoteHost(validated);
};

const redactRemoteUrl = (url) => {
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) {
      parsed.username = "";
      parsed.password = "";
    }
    return parsed.toString();
  } catch {
    return "";
  }
};

export const getGitRemotes = async (req, res) => {
  const context = await getProjectContext(req, res);
  if (!context) return;
  try {
    const result = await withProjectLock(context.projectId, async () => {
      if (!(await repoExists(context.projectId))) return { remotes: [] };
      const { stdout } = await runGit(context.projectId, ["remote", "-v"], { allowFailure: true });
      const seen = new Map();
      for (const line of stdout.split("\n")) {
        const [name, url] = line.trim().split(/\s+/);
        if (!name || !url || seen.has(name)) continue;
        seen.set(name, { name, url: redactRemoteUrl(url) });
      }
      return { remotes: [...seen.values()] };
    });
    res.json(result);
  } catch (error) {
    fail(res, error);
  }
};

export const setGitRemote = mutate(async ({ projectId }, req) => {
  const name = validateRemoteName(req.body?.name);
  const url = validateRemoteUrl(req.body?.url);
  if (!name || !url) {
    const error = new Error("Invalid remote configuration");
    error.status = 400;
    error.clientMessage = "Enter a valid remote name and an https:// repository URL";
    throw error;
  }
  await assertRemoteHost(url);
  const listing = await runGit(projectId, ["remote"]);
  const exists = listing.stdout.split("\n").map((entry) => entry.trim()).includes(name);
  await runGit(projectId, ["remote", exists ? "set-url" : "add", name, url]);
  return { remote: { name, url: redactRemoteUrl(url) } };
});

export const fetchGitRemote = mutate(async ({ projectId }, req) => {
  const remote = await requireRemote(projectId, req.body?.remote);
  await assertStoredRemoteSafe(projectId, remote);
  const outcome = await runGit(projectId, [...remoteSafetyArgs(), "fetch", remote], {
    allowFailure: true,
    env: proxyEnvCleared,
  });
  if (outcome.code !== 0) {
    const error = new Error("Fetch failed");
    error.status = 409;
    error.clientMessage =
      "Fetch failed. Check the remote URL and NEXPULSE_GIT_TOKEN credentials.";
    throw error;
  }
  return { fetched: remote };
});

export const pushGitRemote = mutate(async ({ projectId }, req) => {
  const remote = await requireRemote(projectId, req.body?.remote);
  await assertStoredRemoteSafe(projectId, remote);
  const branch = (await readStatus(projectId)).branch || "main";
  const outcome = await runGit(
    projectId,
    [...remoteSafetyArgs(), "push", "--set-upstream", remote, branch],
    { allowFailure: true, env: proxyEnvCleared },
  );
  if (outcome.code !== 0) {
    const error = new Error("Push failed");
    error.status = 409;
    error.clientMessage =
      "Push failed. Check the remote URL and NEXPULSE_GIT_TOKEN credentials.";
    throw error;
  }
  return { pushed: remote, branch };
});

export const pullGitRemote = mutate(async ({ projectId, userId }, req) => {
  const remote = await requireRemote(projectId, req.body?.remote);
  await assertStoredRemoteSafe(projectId, remote);
  await requireCleanTree(projectId);
  const branch = (await readStatus(projectId)).branch || "main";
  const snapshot = await File.find({ projectId, owner: userId }).lean();
  const outcome = await runGit(
    projectId,
    [...remoteSafetyArgs(), "pull", "--ff-only", remote, branch],
    { allowFailure: true, env: proxyEnvCleared },
  );
  if (outcome.code !== 0) {
    await restoreSnapshot(projectId, userId, snapshot);
    const error = new Error("Pull failed");
    error.status = 409;
    error.clientMessage =
      "Pull failed (remote unavailable, credentials rejected, or non-fast-forward).";
    throw error;
  }
  const summary = await mirrorWorkTreeToDb(projectId, userId);
  return { pulled: remote, branch, files: summary };
});

export const deleteGitRemote = mutate(async ({ projectId }, req) => {
  const name = validateRemoteName(req.params?.name);
  if (!name) {
    const error = new Error("Invalid remote name");
    error.status = 400;
    throw error;
  }
  const listing = await runGit(projectId, ["remote"]);
  const names = listing.stdout.split("\n").map((entry) => entry.trim()).filter(Boolean);
  if (!names.includes(name)) {
    const error = new Error("Remote not found");
    error.status = 404;
    error.clientMessage = "Remote not found";
    throw error;
  }
  await runGit(projectId, ["remote", "remove", name]);
  return { removed: name };
});

/**
 * Resolves one conflicted file. "ours"/"theirs" take a side, "both" keeps both
 * sides; manual resolution stays in the editor and is staged through the normal
 * stage endpoint. A file is never considered resolved just because it was read.
 */
export const resolveGitConflict = mutate(async ({ projectId, userId }, req) => {
  const filePath = normalizeRepoPath(req.body?.path);
  const strategy = String(req.body?.strategy || "");
  if (!filePath || !["ours", "theirs", "both"].includes(strategy)) {
    const error = new Error("Invalid conflict resolution");
    error.status = 400;
    throw error;
  }
  const status = await readStatus(projectId);
  if (!status.conflicted.some((entry) => entry.path === filePath)) {
    const error = new Error("File has no unresolved conflict");
    error.status = 409;
    error.clientMessage = "This file has no unresolved conflict";
    throw error;
  }

  if (strategy === "ours" || strategy === "theirs") {
    await runGit(projectId, ["checkout", `--${strategy}`, "--", filePath]);
  } else {
    const { workDir } = repoPaths(projectId);
    const target = path.resolve(workDir, ...filePath.split("/"));
    if (!target.startsWith(workDir + path.sep)) {
      const error = new Error("Invalid file path");
      error.status = 400;
      throw error;
    }
    const raw = await fsp.readFile(target, "utf8");
    const combined = combineConflictSides(raw);
    const next = typeof combined === "string" ? combined : combined.content;
    await fsp.writeFile(target, next, "utf8");
  }

  await runGit(projectId, ["add", "--", filePath]);
  const summary = await mirrorWorkTreeToDb(projectId, userId);
  const after = await readStatus(projectId);
  return {
    resolved: filePath,
    strategy,
    remainingConflicts: after.conflicted.length,
    files: summary,
  };
});
