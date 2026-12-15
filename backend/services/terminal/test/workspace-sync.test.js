import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createWorkspaceSyncManager,
  __workspaceSyncTestUtils,
} from "../src/workspaceSync.js";

const userId = "64a000000000000000000001";
const projectId = "64a000000000000000000002";
const fileId = "64a000000000000000000003";
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(body),
});

const remoteEntry = (revision = "r1", filePath = "src/index.js", id = fileId) => ({
  id,
  path: filePath,
  type: "file",
  revision,
  encoding: "utf8",
  contentType: "text/javascript",
});

const remoteFolder = () => ({
  id: "64a000000000000000000004",
  path: "src",
  type: "folder",
  revision: "r1",
});

const createFetch = ({
  getContent = () => "remote content",
  getRevision = () => "r1",
  entries = () => [remoteEntry(getRevision())],
  onSync = () => {},
  onManifest = async () => {},
}) => async (url, options = {}) => {
  if (url.startsWith("http://project/")) return response({ _id: projectId });
  if (url.endsWith("/sync")) {
    const body = JSON.parse(options.body);
    const results = await onSync(body.changes);
    return response({ results });
  }
  if (/\/workspace\/[^/]+\/file\//.test(url)) {
    return response({ encoding: "utf8", content: getContent(), contentType: "text/javascript" });
  }
  if (url.startsWith("http://file/workspace/")) {
    await onManifest();
    return response({ entries: entries() });
  }
  throw new Error(`Unexpected workspace test request: ${url}`);
};

const createManager = (workspaceRoot, fetchImpl, io) =>
  createWorkspaceSyncManager({
    fileServiceUrl: "http://file",
    projectServiceUrl: "http://project",
    workspaceRoot,
    fetchImpl,
    io,
    syncIntervalMs: 60000,
    logger: { warn() {}, error() {} },
  });

test("concurrent workspace acquisition waits for one materialization", async () => {
  const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nexpulse-workspace-init-"));
  let markFileRequest;
  const fileRequestStarted = new Promise((resolve) => {
    markFileRequest = resolve;
  });
  let releaseFileRequest;
  const fileRequestGate = new Promise((resolve) => {
    releaseFileRequest = resolve;
  });
  const fetchImpl = createFetch({
    onManifest: async () => {},
  });
  const delayedFetch = async (url, options) => {
    if (/\/workspace\/[^/]+\/file\//.test(url)) {
      markFileRequest();
      await fileRequestGate;
    }
    return fetchImpl(url, options);
  };
  const manager = createManager(workspaceRoot, delayedFetch);
  const acquired = [];

  try {
    const firstPromise = manager.acquire({ projectId, userId, socketId: "socket-a" });
    await fileRequestStarted;
    let secondResolved = false;
    const secondPromise = manager.acquire({ projectId, userId, socketId: "socket-b" })
      .then((session) => {
        secondResolved = true;
        return session;
      });
    await pause(15);
    assert.equal(secondResolved, false);

    releaseFileRequest();
    acquired.push(await firstPromise, await secondPromise);
    assert.equal(acquired[0].root, acquired[1].root);
    assert.equal(
      await fs.readFile(path.join(acquired[0].root, "src", "index.js"), "utf8"),
      "remote content",
    );
  } finally {
    await Promise.allSettled(acquired.map((session) => session.release()));
    await manager.close();
    await fs.rm(workspaceRoot, { recursive: true, force: true });
  }
});

test("new acquisition waits for final sync before reusing a closing workspace", async () => {
  const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nexpulse-workspace-release-"));
  let blockNextManifest = false;
  let markBlockedManifest;
  const blockedManifestStarted = new Promise((resolve) => {
    markBlockedManifest = resolve;
  });
  let releaseBlockedManifest;
  const blockedManifestGate = new Promise((resolve) => {
    releaseBlockedManifest = resolve;
  });
  let remoteContent = "remote content";
  let remoteRevision = "r1";
  let syncChanges = [];
  const fetchImpl = createFetch({
    entries: () => [remoteFolder(), remoteEntry(remoteRevision)],
    getContent: () => remoteContent,
    getRevision: () => remoteRevision,
    onManifest: async () => {
      if (blockNextManifest) {
        blockNextManifest = false;
        markBlockedManifest();
        await blockedManifestGate;
      }
    },
    onSync: async (changes) => changes.map((change) => {
      syncChanges.push(change);
      remoteContent = change.content;
      remoteRevision = "r2";
      return {
        status: "applied",
        operation: "update_file",
        id: fileId,
        path: change.path,
        revision: remoteRevision,
        encoding: "utf8",
        contentType: "text/javascript",
      };
    }),
  });
  const manager = createManager(workspaceRoot, fetchImpl);
  let firstSession;
  let nextSession;

  try {
    firstSession = await manager.acquire({ projectId, userId, socketId: "socket-a" });
    await fs.writeFile(path.join(firstSession.root, "src", "index.js"), "terminal update");

    blockNextManifest = true;
    const releasePromise = firstSession.release();
    await blockedManifestStarted;
    let secondResolved = false;
    const secondPromise = manager.acquire({ projectId, userId, socketId: "socket-b" })
      .then((session) => {
        secondResolved = true;
        return session;
      });
    await pause(15);
    assert.equal(secondResolved, false);

    releaseBlockedManifest();
    await releasePromise;
    nextSession = await secondPromise;
    assert.equal(nextSession.root, firstSession.root);
    assert.equal(
      await fs.readFile(path.join(nextSession.root, "src", "index.js"), "utf8"),
      "terminal update",
    );
    assert.equal(syncChanges.length, 1, JSON.stringify(syncChanges));
    assert.equal(remoteContent, "terminal update");
  } finally {
    await nextSession?.release();
    await firstSession?.release();
    await manager.close();
    await fs.rm(workspaceRoot, { recursive: true, force: true });
  }
});

test("missing state preserves local files and persists unresolved conflict warnings", async () => {
  const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nexpulse-workspace-recovery-"));
  const projectRoot = path.join(workspaceRoot, userId, projectId);
  const events = [];
  const io = {
    to(socketId) {
      return {
        emit(event, payload) {
          events.push({ socketId, event, payload });
        },
      };
    },
  };
  let createdContent = "";
  const fetchImpl = createFetch({
    entries: () => [remoteEntry("r1", "shared.js")],
    getContent: () => "remote version",
    onSync: async (changes) => changes.map((change) => {
      createdContent = change.content;
      return {
        status: "applied",
        operation: "create_file",
        id: crypto.randomUUID(),
        path: change.path,
        revision: "r2",
        encoding: "utf8",
        contentType: "text/javascript",
      };
    }),
  });
  await fs.mkdir(projectRoot, { recursive: true });
  await fs.writeFile(path.join(projectRoot, "shared.js"), "local version");
  await fs.writeFile(path.join(projectRoot, "untracked.js"), "recover me");

  try {
    const firstManager = createManager(workspaceRoot, fetchImpl, io);
    const first = await firstManager.acquire({ projectId, userId, socketId: "socket-a" });
    assert.equal(await fs.readFile(path.join(projectRoot, "shared.js"), "utf8"), "local version");
    assert.equal(createdContent, "recover me");
    assert.ok(events.some((event) =>
      event.socketId === "socket-a" &&
      event.event === "terminal:sync-warning" &&
      event.payload.path === "shared.js",
    ));
    await firstManager.close();

    const statePath = path.join(workspaceRoot, ".sync-state", userId, `${projectId}.json`);
    const savedState = JSON.parse(await fs.readFile(statePath, "utf8"));
    assert.equal(savedState.version, 2);
    assert.ok(savedState.conflicts.includes("shared.js"));

    const secondManager = createManager(workspaceRoot, fetchImpl, io);
    const second = await secondManager.acquire({ projectId, userId, socketId: "socket-b" });
    assert.equal(await fs.readFile(path.join(projectRoot, "shared.js"), "utf8"), "local version");
    assert.ok(events.some((event) =>
      event.socketId === "socket-b" &&
      event.event === "terminal:sync-warning" &&
      event.payload.path === "shared.js",
    ));
    await second.release();
    await secondManager.close();
    await first.release();
  } finally {
    await fs.rm(workspaceRoot, { recursive: true, force: true });
  }
});

test("malformed workspace state recovers without deleting local-only files", async () => {
  const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nexpulse-workspace-corrupt-"));
  const projectRoot = path.join(workspaceRoot, userId, projectId);
  const statePath = path.join(workspaceRoot, ".sync-state", userId, `${projectId}.json`);
  let uploadedContent;
  await fs.mkdir(projectRoot, { recursive: true });
  await fs.mkdir(path.dirname(statePath), { recursive: true });
  await fs.writeFile(path.join(projectRoot, "local-only.js"), "keep this file");
  await fs.writeFile(statePath, "{not valid json", "utf8");

  const fetchImpl = createFetch({
    entries: () => [],
    onSync: async (changes) => changes.map((change) => {
      uploadedContent = change.content;
      return {
        status: "applied",
        operation: "create_file",
        id: crypto.randomUUID(),
        path: change.path,
        revision: "r1",
        encoding: "utf8",
        contentType: "text/javascript",
      };
    }),
  });
  const manager = createManager(workspaceRoot, fetchImpl);

  try {
    const session = await manager.acquire({ projectId, userId, socketId: "socket-a" });
    assert.equal(await fs.readFile(path.join(projectRoot, "local-only.js"), "utf8"), "keep this file");
    assert.equal(uploadedContent, "keep this file");
    await session.release();
    await manager.close();
  } finally {
    await fs.rm(workspaceRoot, { recursive: true, force: true });
  }
});

test("workspace sync ignores package and build trees at any depth", async () => {
  const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nexpulse-workspace-ignored-"));
  const projectRoot = path.join(workspaceRoot, userId, projectId);
  const uploadedPaths = [];
  await fs.mkdir(path.join(projectRoot, "app", "node_modules", "pkg"), { recursive: true });
  await fs.mkdir(path.join(projectRoot, "app", ".venv", "lib"), { recursive: true });
  await fs.mkdir(path.join(projectRoot, "app", "src"), { recursive: true });
  await fs.writeFile(path.join(projectRoot, "app", "node_modules", "pkg", "index.js"), "dep");
  await fs.writeFile(path.join(projectRoot, "app", ".venv", "lib", "python.py"), "venv");
  await fs.writeFile(path.join(projectRoot, "app", "src", "main.js"), "source");

  const fetchImpl = createFetch({
    entries: () => [],
    onSync: async (changes) => {
      for (const change of changes) {
        uploadedPaths.push(change.path);
      }
      return changes.map((change) => ({
        status: "applied",
        operation: change.operation === "mkdir" ? "mkdir" : "create_file",
        id: crypto.randomUUID(),
        path: change.path,
        revision: "r1",
        encoding: "utf8",
        contentType: "text/javascript",
      }));
    },
  });
  await fs.mkdir(projectRoot, { recursive: true });
  const manager = createManager(workspaceRoot, fetchImpl);

  try {
    const session = await manager.acquire({ projectId, userId, socketId: "socket-a" });
    assert.ok(uploadedPaths.includes("app/src/main.js"));
    assert.equal(uploadedPaths.some((entry) => entry.includes("node_modules")), false);
    assert.equal(uploadedPaths.some((entry) => entry.includes(".venv")), false);
    await session.release();
    await manager.close();
  } finally {
    await fs.rm(workspaceRoot, { recursive: true, force: true });
  }
});

test("workspace sync batches changes so large projects stay within file-service limits", async () => {
  const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nexpulse-workspace-batch-"));
  const projectRoot = path.join(workspaceRoot, userId, projectId);
  const batchSizes = [];
  await fs.mkdir(projectRoot, { recursive: true });
  await Promise.all(
    Array.from({ length: 401 }, (_, index) =>
      fs.writeFile(path.join(projectRoot, `file-${String(index).padStart(3, "0")}.txt`), `content ${index}`),
    ),
  );

  const fetchImpl = createFetch({
    entries: () => [],
    onSync: async (changes) => {
      batchSizes.push(changes.length);
      return changes.map((change) => ({
        status: "applied",
        operation: change.operation === "mkdir" ? "mkdir" : "create_file",
        id: crypto.randomUUID(),
        path: change.path,
        revision: "r1",
        encoding: "utf8",
        contentType: "text/plain",
      }));
    },
  });
  const manager = createManager(workspaceRoot, fetchImpl);

  try {
    const session = await manager.acquire({ projectId, userId, socketId: "socket-a" });
    assert.ok(batchSizes.length >= 2, `expected multiple sync batches, got ${batchSizes.join(",")}`);
    assert.ok(batchSizes.every((size) => size <= 400), `batch exceeded 400 changes: ${batchSizes.join(",")}`);
    assert.equal(batchSizes.reduce((total, size) => total + size, 0), 401);
    await session.release();
    await manager.close();
  } finally {
    await fs.rm(workspaceRoot, { recursive: true, force: true });
  }
});

test("workspace paths reject symlinked parents", async (t) => {
  const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nexpulse-workspace-link-"));
  const outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nexpulse-workspace-outside-"));
  try {
    const linkPath = path.join(workspaceRoot, "linked");
    try {
      await fs.symlink(outsideRoot, linkPath, process.platform === "win32" ? "junction" : "dir");
    } catch (error) {
      if (["EPERM", "EACCES", "ENOTSUP"].includes(error.code)) {
        t.skip("symbolic links are unavailable in this environment");
        return;
      }
      throw error;
    }
    await assert.rejects(
      __workspaceSyncTestUtils.assertSafeWorkspacePath(workspaceRoot, "linked/file.txt"),
      /symbolic link/,
    );
  } finally {
    await fs.rm(workspaceRoot, { recursive: true, force: true });
    await fs.rm(outsideRoot, { recursive: true, force: true });
  }
});
