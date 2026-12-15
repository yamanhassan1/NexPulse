import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { internalHeaders } from "../../../shared/src/http/internalAuth.js";
import { isValidObjectId } from "../../../shared/src/http/controllerHelpers.js";

const IGNORED_DIRECTORIES = new Set([
  ".git",
  ".nexpulse",
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".gradle",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".parcel-cache",
  ".cache",
  "coverage",
  "dist",
  "build",
  "out",
  ".output",
  ".angular",
  ".expo",
  ".dart_tool",
  ".tox",
  ".nox",
  ".eggs",
  "target",
  "vendor",
  "bower_components",
]);
const STATE_VERSION = 2;
const DEFAULT_SYNC_INTERVAL_MS = 2000;
const DEFAULT_MAX_SCAN_ENTRIES = 50000;

const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const localSignature = (entry) =>
  entry.type === "folder" ? "folder" : `${entry.size}:${entry.mtimeMs}`;

const normalizeWorkspacePath = (value) => {
  const raw = String(value || "");
  if (!raw || raw.startsWith("/") || /^[a-z]:/i.test(raw)) {
    throw new Error("Invalid project workspace path");
  }
  const normalized = raw.replace(/\\/g, "/");
  const parts = normalized.split("/");
  if (
    !parts.length ||
    parts.some((part) => !part || part === "." || part === ".." || part.includes("\0"))
  ) {
    throw new Error("Invalid project workspace path");
  }
  return parts.join("/");
};

const safeTarget = (root, relativePath) => {
  const relative = normalizeWorkspacePath(relativePath);
  const target = path.resolve(root, ...relative.split("/"));
  const absoluteRoot = path.resolve(root);
  const relativeTarget = path.relative(absoluteRoot, target);
  if (
    !relativeTarget ||
    relativeTarget === ".." ||
    relativeTarget.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativeTarget)
  ) {
    throw new Error("Project workspace path escaped its root");
  }
  return target;
};

const assertSafeWorkspacePath = async (root, relativePath, { checkLeaf = true } = {}) => {
  const target = safeTarget(root, relativePath);
  const absoluteRoot = path.resolve(root);
  const rootStats = await fsp.lstat(absoluteRoot);
  if (rootStats.isSymbolicLink() || !rootStats.isDirectory()) {
    throw new Error("Project workspace root is not a real directory");
  }
  const realRoot = await fsp.realpath(absoluteRoot);
  const parts = normalizeWorkspacePath(relativePath).split("/");
  const checkedParts = checkLeaf ? parts : parts.slice(0, -1);
  let current = absoluteRoot;

  for (let index = 0; index < checkedParts.length; index += 1) {
    current = path.join(current, checkedParts[index]);
    let stats;
    try {
      stats = await fsp.lstat(current);
    } catch (error) {
      if (error.code === "ENOENT") break;
      throw error;
    }
    if (stats.isSymbolicLink()) {
      throw new Error("Project workspace path contains a symbolic link");
    }
    if (index < checkedParts.length - 1 && !stats.isDirectory()) {
      throw new Error("Project workspace parent is not a directory");
    }
    const realPath = await fsp.realpath(current);
    const relativeRealPath = path.relative(realRoot, realPath);
    if (
      relativeRealPath === ".." ||
      relativeRealPath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativeRealPath)
    ) {
      throw new Error("Project workspace path escaped its root");
    }
  }
  return target;
};

const mapLimit = async (items, limit, callback) => {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await callback(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
};

const parseResponse = async (response) => {
  const text = await response.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { message: text };
  }
  if (!response.ok) {
    const error = new Error(body?.message || `Service returned ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return body;
};

const detectEncoding = (buffer) => {
  const text = buffer.toString("utf8");
  return Buffer.from(text, "utf8").equals(buffer)
    ? { encoding: "utf8", content: text }
    : { encoding: "base64", content: buffer.toString("base64") };
};

const entryFromState = (entry) => {
  if (
    !entry ||
    typeof entry.path !== "string" ||
    !["file", "folder"].includes(entry.type) ||
    typeof entry.revision !== "string" ||
    typeof entry.localSignature !== "string"
  ) {
    return null;
  }
  try {
    normalizeWorkspacePath(entry.path);
  } catch {
    return null;
  }
  return {
    id: String(entry.id || ""),
    path: entry.path,
    type: entry.type,
    revision: entry.revision,
    encoding: entry.encoding === "base64" ? "base64" : "utf8",
    contentType: typeof entry.contentType === "string" ? entry.contentType : "",
    localSignature: entry.localSignature,
    localHash: typeof entry.localHash === "string" ? entry.localHash : "",
  };
};

export const createWorkspaceSyncManager = ({
  fileServiceUrl = process.env.FILE_SERVICE_URL || "http://127.0.0.1:8003",
  projectServiceUrl = process.env.PROJECT_SERVICE_URL || "http://127.0.0.1:8002",
  workspaceRoot = process.env.NEXPULSE_WORKSPACE_ROOT || path.join(os.homedir(), ".nexpulse", "workspaces"),
  fetchImpl = fetch,
  withWorkspaceLock = (_key, fn) => fn(),
  io,
  onAccessRevoked = async () => {},
  syncIntervalMs = DEFAULT_SYNC_INTERVAL_MS,
  maxScanEntries = Number(process.env.NEXPULSE_WORKSPACE_MAX_FILES || DEFAULT_MAX_SCAN_ENTRIES),
  logger = console,
}) => {
  if (!Number.isSafeInteger(maxScanEntries) || maxScanEntries < 100) {
    throw new Error("NEXPULSE_WORKSPACE_MAX_FILES must be an integer of at least 100");
  }
  const absoluteWorkspaceRoot = path.resolve(workspaceRoot);
  const stateRoot = path.join(absoluteWorkspaceRoot, ".sync-state");
  const contexts = new Map();

  const serviceRequest = async (url, userId, options = {}) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetchImpl(url, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          "x-user-id": String(userId),
          ...internalHeaders(),
          ...(options.headers || {}),
        },
        signal: controller.signal,
      });
      return await parseResponse(response);
    } finally {
      clearTimeout(timeout);
    }
  };

  const getManifest = (projectId, userId) =>
    serviceRequest(`${fileServiceUrl}/workspace/${projectId}`, userId);

  const getProject = (projectId, userId) =>
    serviceRequest(`${projectServiceUrl}/${projectId}`, userId);

  const getWorkspaceFile = (projectId, fileId, userId) =>
    serviceRequest(`${fileServiceUrl}/workspace/${projectId}/file/${fileId}`, userId);

  const readState = async (statePath) => {
    try {
      const state = JSON.parse(await fsp.readFile(statePath, "utf8"));
      if (![1, STATE_VERSION].includes(state?.version) || !Array.isArray(state.entries)) {
        return null;
      }
      const entries = state.entries.map(entryFromState).filter(Boolean);
      const conflicts = (state.version === STATE_VERSION && Array.isArray(state.conflicts)
        ? state.conflicts
        : []).filter((relativePath) => {
        if (typeof relativePath !== "string") return false;
        try {
          normalizeWorkspacePath(relativePath);
          return true;
        } catch {
          return false;
        }
      });
      return {
        baseline: new Map(entries.map((entry) => [entry.path, entry])),
        conflicts: new Set(conflicts),
      };
    } catch (error) {
      if (error.code === "ENOENT") return null;
      if (error instanceof SyntaxError) {
        logger.warn(`[terminal-workspace-sync] invalid state file; recovering workspace state`);
        return null;
      }
      throw error;
    }
  };

  const saveState = async (context) => {
    await fsp.mkdir(path.dirname(context.statePath), { recursive: true });
    const temporaryPath = `${context.statePath}.${process.pid}.tmp`;
    const entries = [...context.baseline.values()].map((entry) => ({
      id: entry.id,
      path: entry.path,
      type: entry.type,
      revision: entry.revision,
      encoding: entry.encoding,
      contentType: entry.contentType,
      localSignature: entry.localSignature,
      localHash: entry.localHash,
    }));
    await fsp.writeFile(
      temporaryPath,
      JSON.stringify({
        version: STATE_VERSION,
        entries,
        conflicts: [...context.conflicts],
      }),
      "utf8",
    );
    try {
      await fsp.rename(temporaryPath, context.statePath);
    } catch (error) {
      if (!["EEXIST", "EPERM"].includes(error.code)) throw error;
      await fsp.rm(context.statePath, { force: true });
      await fsp.rename(temporaryPath, context.statePath);
    }
  };

  const scanWorkspace = async (root) => {
    const rootStats = await fsp.lstat(root);
    if (rootStats.isSymbolicLink() || !rootStats.isDirectory()) {
      throw new Error("Project workspace root is not a real directory");
    }
    const entries = new Map();
    const walk = async (directory, relativeDirectory = "") => {
      const directoryStats = await fsp.lstat(directory);
      if (directoryStats.isSymbolicLink() || !directoryStats.isDirectory()) return;
      const children = await fsp.readdir(directory, { withFileTypes: true });
      for (const child of children) {
        // Build outputs and package-manager trees are local-only at every depth,
        // so installing a project inside a subdirectory cannot flood MongoDB.
        if (child.isDirectory() && IGNORED_DIRECTORIES.has(child.name)) {
          continue;
        }
        const relativePath = relativeDirectory
          ? `${relativeDirectory}/${child.name}`
          : child.name;
        let safeRelative;
        try {
          safeRelative = normalizeWorkspacePath(relativePath);
        } catch {
          continue;
        }
        if (child.isSymbolicLink()) continue;
        const target = await assertSafeWorkspacePath(root, safeRelative);
        const stats = await fsp.lstat(target);
        if (stats.isDirectory()) {
          entries.set(safeRelative, {
            path: safeRelative,
            type: "folder",
            size: 0,
            mtimeMs: stats.mtimeMs,
            localSignature: "folder",
          });
          if (entries.size > maxScanEntries) {
            throw new Error(
              `Project workspace exceeds the terminal sync limit of ${maxScanEntries} entries`,
            );
          }
          await walk(target, safeRelative);
        } else if (stats.isFile()) {
          entries.set(safeRelative, {
            path: safeRelative,
            type: "file",
            size: stats.size,
            mtimeMs: stats.mtimeMs,
            localSignature: `${stats.size}:${stats.mtimeMs}`,
          });
          if (entries.size > maxScanEntries) {
            throw new Error(
              `Project workspace exceeds the terminal sync limit of ${maxScanEntries} entries`,
            );
          }
        }
      }
    };
    await walk(root);
    return entries;
  };

  const readLocalFile = async (context, local, base = null) => {
    const target = await assertSafeWorkspacePath(context.root, local.path);
    const bytes = await fsp.readFile(target);
    const detected = base?.encoding === "base64"
      ? { encoding: "base64", content: bytes.toString("base64") }
      : detectEncoding(bytes);
    return {
      ...detected,
      hash: hash(bytes),
      contentType: base?.contentType || (detected.encoding === "base64" ? "application/octet-stream" : ""),
    };
  };

  const writeRemoteEntry = async (context, projectId, userId, remote) => {
    const target = await assertSafeWorkspacePath(context.root, remote.path);
    if (remote.type === "folder") {
      await fsp.mkdir(target, { recursive: true });
      return {
        ...remote,
        localSignature: "folder",
        localHash: "",
      };
    }
    const file = await getWorkspaceFile(projectId, remote.id, userId);
    const bytes = file.encoding === "base64"
      ? Buffer.from(file.content || "", "base64")
      : Buffer.from(file.content || "", "utf8");
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await assertSafeWorkspacePath(context.root, remote.path);
    await fsp.writeFile(target, bytes);
    const stats = await fsp.stat(target);
    return {
      ...remote,
      encoding: file.encoding === "base64" ? "base64" : "utf8",
      contentType: file.contentType || "",
      localSignature: `${stats.size}:${stats.mtimeMs}`,
      localHash: hash(bytes),
    };
  };

  const removeLocalEntry = async (context, relativePath) => {
    const target = await assertSafeWorkspacePath(context.root, relativePath, {
      checkLeaf: false,
    });
    await fsp.rm(target, { recursive: true, force: true });
  };

  const emitChanges = (context, results) => {
    const changes = results
      .filter((result) =>
        result.status === "applied" &&
        ["create_file", "update_file", "delete_file"].includes(result.operation),
      )
      .map((result) => ({
        operation: result.operation,
        fileId: result.id,
        relPath: result.path,
        name: result.name || result.path.split("/").at(-1),
      }));
    if (!changes.length || !io) return;
    for (const socketId of context.sockets) {
      io.to(socketId).emit("terminal:files-changed", changes);
    }
  };

  const warnConflict = (context, relativePath) => {
    if (context.conflicts.has(relativePath)) return;
    context.conflicts.add(relativePath);
    for (const socketId of context.sockets) {
      io?.to(socketId).emit("terminal:sync-warning", {
        path: relativePath,
        message: "A concurrent project file change was detected. Neither version was overwritten; resolve the conflict before continuing.",
      });
    }
  };

  const warnSyncFailure = (context, message = "") => {
    if (context.syncFailureActive) return;
    context.syncFailureActive = true;
    for (const socketId of context.sockets) {
      io?.to(socketId).emit("terminal:sync-warning", {
        message: message || "Project file sync is unavailable.",
      });
    }
  };

  const notifyContextState = (context, socketId) => {
    for (const relativePath of context.conflicts) {
      io?.to(socketId).emit("terminal:sync-warning", {
        path: relativePath,
        message: "A concurrent project file change was detected. Neither version was overwritten; resolve the conflict before continuing.",
      });
    }
    if (context.syncFailureActive) {
      io?.to(socketId).emit("terminal:sync-warning", {
        message: "Project file sync is unavailable.",
      });
    }
  };

  const applyLocalChanges = async (context, changes) => {
    if (!changes.length) return [];
    // The file service accepts at most 400 changes and 16 MiB per request.
    // Split batches so installing or scaffolding a large project still syncs.
    const MAX_BATCH_FILES = 400;
    const MAX_BATCH_BYTES = 12 * 1024 * 1024;
    const batches = [];
    let batch = [];
    let batchBytes = 0;
    for (const change of changes) {
      const size = typeof change.content === "string"
        ? (change.encoding === "base64"
          ? Math.floor((change.content.length * 3) / 4)
          : Buffer.byteLength(change.content, "utf8"))
        : 0;
      if (batch.length && (batch.length >= MAX_BATCH_FILES || batchBytes + size > MAX_BATCH_BYTES)) {
        batches.push(batch);
        batch = [];
        batchBytes = 0;
      }
      batch.push(change);
      batchBytes += size;
    }
    if (batch.length) batches.push(batch);

    const results = [];
    for (const batchChanges of batches) {
      const body = await serviceRequest(
        `${fileServiceUrl}/workspace/${context.projectId}/sync`,
        context.userId,
        {
          method: "POST",
          body: JSON.stringify({ changes: batchChanges }),
        },
      );
      const batchResults = body.results || [];
      results.push(...batchResults);
      emitChanges(context, batchResults);
    }
    return results;
  };

  const refreshBaselineForLocalChange = async (context, result, localEntries) => {
    if (result.status !== "applied") {
      if (result.status === "conflict") warnConflict(context, result.path);
      else warnSyncFailure(context, result.message);
      return;
    }
    context.conflicts.delete(result.path);
    if (result.operation === "delete_file") {
      context.baseline.delete(result.path);
      return;
    }
    const local = localEntries.get(result.path);
    if (!local) return;
    let localHash = "";
    let encoding = result.encoding || "utf8";
    let contentType = result.contentType || "";
    if (local.type === "file") {
      const content = await readLocalFile(context, local, { encoding, contentType });
      localHash = content.hash;
      encoding = content.encoding;
      contentType = content.contentType;
    }
    context.baseline.set(result.path, {
      ...result,
      path: result.path,
      localSignature: localSignature(local),
      localHash,
      encoding,
      contentType,
    });
  };

  const syncContext = async (context, { allowClosing = false } = {}) => {
    if (context.closed) return;
    if (context.closing && !allowClosing) return context.syncPromise;
    if (context.syncing) return context.syncPromise;
    context.syncing = true;
    let resolveSync;
    context.syncPromise = new Promise((resolve) => {
      resolveSync = resolve;
    });
    try {
      await withWorkspaceLock(context.key, async () => {
        const [manifest, localEntries] = await Promise.all([
          getManifest(context.projectId, context.userId),
          scanWorkspace(context.root),
        ]);
      const remoteEntries = new Map(
        (manifest.entries || []).map((entry) => [entry.path, entry]),
      );
      const base = context.baseline;
      const localChanges = [];

      for (const remote of remoteEntries.values()) {
        const previous = base.get(remote.path);
        const local = localEntries.get(remote.path);

        if (!previous) {
          if (!local) {
            const applied = await writeRemoteEntry(context, context.projectId, context.userId, remote);
            base.set(remote.path, applied);
          } else {
            const matchesRemote =
              local.type === remote.type &&
              (remote.type === "folder" ||
                (await readLocalFile(context, local).then((entry) => entry.hash)) ===
                  (await getWorkspaceFile(context.projectId, remote.id, context.userId)
                    .then((file) => hash(file.encoding === "base64"
                      ? Buffer.from(file.content || "", "base64")
                      : Buffer.from(file.content || "", "utf8")))));
            if (matchesRemote) {
              const applied = await writeRemoteEntry(context, context.projectId, context.userId, remote);
              base.set(remote.path, applied);
            } else {
              warnConflict(context, remote.path);
            }
          }
          continue;
        }

        if (previous.type !== remote.type || previous.revision !== remote.revision) {
          if (context.conflicts.has(remote.path)) {
            if (local?.type === remote.type && remote.type === "file") {
              const [localFile, remoteFile] = await Promise.all([
                readLocalFile(context, local, previous),
                getWorkspaceFile(context.projectId, remote.id, context.userId),
              ]);
              const remoteBytes = remoteFile.encoding === "base64"
                ? Buffer.from(remoteFile.content || "", "base64")
                : Buffer.from(remoteFile.content || "", "utf8");
              if (localFile.hash === hash(remoteBytes)) {
                const applied = await writeRemoteEntry(
                  context,
                  context.projectId,
                  context.userId,
                  remote,
                );
                base.set(remote.path, applied);
                context.conflicts.delete(remote.path);
              } else {
                warnConflict(context, remote.path);
              }
            } else {
              warnConflict(context, remote.path);
            }
            continue;
          }
          if (!local) {
            const applied = await writeRemoteEntry(context, context.projectId, context.userId, remote);
            base.set(remote.path, applied);
            warnConflict(context, remote.path);
            continue;
          }
          if (local.type === remote.type && localSignature(local) === previous.localSignature) {
            const applied = await writeRemoteEntry(context, context.projectId, context.userId, remote);
            base.set(remote.path, applied);
            context.conflicts.delete(remote.path);
          } else if (local.type === remote.type && remote.type === "file") {
            const [localFile, remoteFile] = await Promise.all([
              readLocalFile(context, local, previous),
              getWorkspaceFile(context.projectId, remote.id, context.userId),
            ]);
            const remoteBytes = remoteFile.encoding === "base64"
              ? Buffer.from(remoteFile.content || "", "base64")
              : Buffer.from(remoteFile.content || "", "utf8");
            if (localFile.hash === hash(remoteBytes)) {
              const applied = await writeRemoteEntry(context, context.projectId, context.userId, remote);
              base.set(remote.path, applied);
              context.conflicts.delete(remote.path);
            } else {
              warnConflict(context, remote.path);
            }
          } else {
            warnConflict(context, remote.path);
          }
          continue;
        }

        if (!local) {
          localChanges.push({
            operation: "delete",
            path: remote.path,
            baseRevision: previous.revision,
          });
          continue;
        }
        if (local.type !== remote.type) {
          warnConflict(context, remote.path);
          continue;
        }
        if (remote.type === "file" && localSignature(local) !== previous.localSignature) {
          const file = await readLocalFile(context, local, previous);
          localChanges.push({
            operation: "write",
            path: remote.path,
            content: file.content,
            encoding: file.encoding,
            contentType: file.contentType,
            baseRevision: previous.revision,
          });
        }
      }

      for (const previous of base.values()) {
        if (remoteEntries.has(previous.path)) continue;
        const local = localEntries.get(previous.path);
        if (!local) {
          base.delete(previous.path);
          continue;
        }
        if (local.type === "folder") {
          const changedDescendant = [...localEntries.values()].some((entry) => {
            if (!entry.path.startsWith(`${previous.path}/`)) return false;
            const descendantBase = base.get(entry.path);
            return !descendantBase ||
              (entry.type === "file" &&
                localSignature(entry) !== descendantBase.localSignature);
          });
          if (changedDescendant) {
            warnConflict(context, previous.path);
            continue;
          }
        }
        if (
          local.type === previous.type &&
          (local.type === "folder" || localSignature(local) === previous.localSignature)
        ) {
          await removeLocalEntry(context, previous.path);
          base.delete(previous.path);
          continue;
        }
        if (local.type === "file") {
          const file = await readLocalFile(context, local, previous);
          localChanges.push({
            operation: "write",
            path: previous.path,
            content: file.content,
            encoding: file.encoding,
            contentType: file.contentType,
            baseRevision: null,
          });
          warnConflict(context, previous.path);
        } else {
          warnConflict(context, previous.path);
        }
      }

      for (const local of localEntries.values()) {
        if (remoteEntries.has(local.path) || base.has(local.path)) continue;
        if (local.type === "folder") {
          localChanges.push({ operation: "mkdir", path: local.path, baseRevision: null });
        } else {
          const file = await readLocalFile(context, local);
          localChanges.push({
            operation: "write",
            path: local.path,
            content: file.content,
            encoding: file.encoding,
            contentType: file.contentType,
            baseRevision: null,
          });
        }
      }

      localChanges.sort((a, b) => {
        if (a.operation === "delete" && b.operation !== "delete") return 1;
        if (a.operation !== "delete" && b.operation === "delete") return -1;
        if (a.operation === "delete") return b.path.split("/").length - a.path.split("/").length;
        if (a.operation === "mkdir" && b.operation !== "mkdir") return -1;
        if (a.operation !== "mkdir" && b.operation === "mkdir") return 1;
        return a.path.split("/").length - b.path.split("/").length;
      });

      const results = await applyLocalChanges(context, localChanges);
      for (const result of results) {
        await refreshBaselineForLocalChange(context, result, localEntries);
      }

        context.syncFailureActive = false;
        await saveState(context);
      });
    } catch (error) {
      if (error.status === 404) {
        await revokeContext(context);
      } else {
        logger.warn(`[terminal-workspace-sync] project=${context.projectId} error=${error.message}`);
        warnSyncFailure(context, error.message);
      }
    } finally {
      context.syncing = false;
      context.syncPromise = null;
      resolveSync();
    }
  };

  const revokeContext = async (context) => {
    if (context.closed) return;
    context.closed = true;
    clearInterval(context.remoteTimer);
    clearTimeout(context.localTimer);
    context.watcher?.close();
    contexts.delete(context.key);
    await onAccessRevoked({
      projectId: context.projectId,
      userId: context.userId,
      sockets: [...context.sockets],
    });
    try {
      await fsp.rm(context.root, { recursive: true, force: true });
      await fsp.rm(context.statePath, { force: true });
    } catch (error) {
      logger.warn(`[terminal-workspace-sync] project=${context.projectId} cleanup=${error.message}`);
    }
  };

  const initializeWorkspace = async (context) => {
    await fsp.mkdir(context.root, { recursive: true });
    await fsp.mkdir(stateRoot, { recursive: true });
    const storedBaseline = await readState(context.statePath);
    const manifest = await getManifest(context.projectId, context.userId);

    if (storedBaseline) {
      context.baseline = storedBaseline.baseline;
      context.conflicts = storedBaseline.conflicts;
      await syncContext(context);
      return;
    }

    const remoteEntries = [...(manifest.entries || [])].sort((a, b) => {
      if (a.type === "folder" && b.type !== "folder") return -1;
      if (a.type !== "folder" && b.type === "folder") return 1;
      return a.path.split("/").length - b.path.split("/").length;
    });
    const localEntries = await scanWorkspace(context.root);

    for (const remote of remoteEntries) {
      const local = localEntries.get(remote.path);
      if (!local) {
        context.baseline.set(
          remote.path,
          await writeRemoteEntry(context, context.projectId, context.userId, remote),
        );
        continue;
      }

      if (remote.type === "folder" && local.type === "folder") {
        context.baseline.set(remote.path, {
          ...remote,
          localSignature: "folder",
          localHash: "",
        });
        continue;
      }

      if (remote.type === "file" && local.type === "file") {
        const [localFile, remoteFile] = await Promise.all([
          readLocalFile(context, local),
          getWorkspaceFile(context.projectId, remote.id, context.userId),
        ]);
        const remoteBytes = remoteFile.encoding === "base64"
          ? Buffer.from(remoteFile.content || "", "base64")
          : Buffer.from(remoteFile.content || "", "utf8");
        const entry = {
          ...remote,
          encoding: remoteFile.encoding === "base64" ? "base64" : "utf8",
          contentType: remoteFile.contentType || "",
          localSignature: localSignature(local),
          localHash: localFile.hash,
        };
        context.baseline.set(remote.path, entry);
        if (localFile.hash !== hash(remoteBytes)) {
          context.conflicts.add(remote.path);
          warnConflict(context, remote.path);
        }
        continue;
      }

      context.baseline.set(remote.path, {
        ...remote,
        localSignature: localSignature(local),
        localHash: "",
      });
      context.conflicts.add(remote.path);
      warnConflict(context, remote.path);
    }
    await syncContext(context);
  };

  const startWatchers = (context) => {
    const scheduleLocalSync = (filename) => {
      if (filename) {
        const firstSegment = String(filename).replace(/\\/g, "/").split("/")[0];
        if (IGNORED_DIRECTORIES.has(firstSegment)) return;
      }
      clearTimeout(context.localTimer);
      context.localTimer = setTimeout(() => {
        void syncContext(context);
      }, 250);
    };

    try {
      context.watcher = fs.watch(context.root, { recursive: true }, (_event, filename) => {
        scheduleLocalSync(filename);
      });
      context.watcher.on("error", (error) => {
        logger.warn(`[terminal-workspace-sync] project=${context.projectId} watcher=${error.message}`);
      });
    } catch (error) {
      logger.warn(`[terminal-workspace-sync] project=${context.projectId} watcher unavailable=${error.message}`);
    }
    context.remoteTimer = setInterval(() => {
      void syncContext(context);
    }, syncIntervalMs);
    context.remoteTimer.unref?.();
  };

  const stopWatchers = (context) => {
    clearInterval(context.remoteTimer);
    clearTimeout(context.localTimer);
    context.remoteTimer = null;
    context.localTimer = null;
    context.watcher?.close();
    context.watcher = null;
  };

  const closeContext = (context) => {
    if (context.closePromise) return context.closePromise;
    context.closing = true;
    stopWatchers(context);
    context.closePromise = (async () => {
      try {
        await context.initialization;
      } catch {
        if (context.closed) return;
        throw new Error("Project workspace initialization failed during cleanup");
      }
      if (context.closed) return;
      if (context.syncPromise) await context.syncPromise;
      await syncContext(context, { allowClosing: true });
      context.closed = true;
      if (contexts.get(context.key) === context) contexts.delete(context.key);
    })();
    return context.closePromise;
  };

  const acquire = async ({ projectId, userId, socketId }) => {
    const normalizedProjectId = String(projectId || "");
    const normalizedUserId = String(userId || "");
    if (!isValidObjectId(normalizedProjectId) || !isValidObjectId(normalizedUserId)) {
      throw new Error("Valid project and authenticated user are required");
    }

    await getProject(normalizedProjectId, normalizedUserId);
    const key = `${normalizedUserId}:${normalizedProjectId}`;
    let context;
    while (true) {
      context = contexts.get(key);
      if (context?.closing) {
        await context.closePromise;
        continue;
      }
      if (!context) {
        const root = path.resolve(absoluteWorkspaceRoot, normalizedUserId, normalizedProjectId);
        const relativeRoot = path.relative(absoluteWorkspaceRoot, root);
        if (
          !relativeRoot ||
          relativeRoot.startsWith(`..${path.sep}`) ||
          path.isAbsolute(relativeRoot)
        ) {
          throw new Error("Invalid project workspace root");
        }
        context = {
          key,
          root,
          statePath: path.join(stateRoot, normalizedUserId, `${normalizedProjectId}.json`),
          projectId: normalizedProjectId,
          userId: normalizedUserId,
          sockets: new Set(),
          baseline: new Map(),
          conflicts: new Set(),
          syncing: false,
          syncPromise: null,
          initialization: null,
          closing: false,
          closePromise: null,
          closed: false,
          watcher: null,
          localTimer: null,
          remoteTimer: null,
        };
        contexts.set(key, context);
        context.initialization = (async () => {
          try {
            await initializeWorkspace(context);
            if (!context.closing && !context.closed) startWatchers(context);
          } catch (error) {
            context.closed = true;
            if (contexts.get(key) === context) contexts.delete(key);
            throw error;
          }
        })();
      }
      try {
        await context.initialization;
      } catch (error) {
        if (contexts.get(key) === context) contexts.delete(key);
        throw error;
      }
      if (
        context.closed ||
        context.closing ||
        contexts.get(key) !== context
      ) {
        continue;
      }
      context.sockets.add(socketId);
      notifyContextState(context, socketId);
      break;
    }

    let released = false;
    return {
      root: context.root,
      cwd: "/workspace",
      release: async () => {
        if (released) return;
        released = true;
        context.sockets.delete(socketId);
        if (context.sockets.size === 0) await closeContext(context);
      },
    };
  };

  return {
    acquire,
    async close() {
      await Promise.all([...contexts.values()].map(closeContext));
    },
  };
};

export const __workspaceSyncTestUtils = {
  normalizeWorkspacePath,
  safeTarget,
  assertSafeWorkspacePath,
};
