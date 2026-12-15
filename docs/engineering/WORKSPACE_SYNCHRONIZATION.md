# NexPulse Workspace Synchronization Architecture Audit

## 1. Executive Summary & Answers to Core Audit Questions

1. **Authoritative Source of Project Files**: MongoDB (`files` collection managed by `backend/services/file/`). All durable state, ownership (`owner`, `projectId`), tree hierarchy (`parentId`), and soft-deletes (`isDeleted`, `deletedBatch`) live here.
2. **Storage Model**: **MongoDB + Ephemeral/Local Caches (No Object Storage)**. Text (`utf8`) and binary (`base64`) file contents are stored inline in `File.content` in MongoDB. Secondary copies exist in browser `localStorage` (editor drafts/tabs) and on the Terminal Service host filesystem (`~/.nexpulse/workspaces` or `NEXPULSE_WORKSPACE_ROOT`) bind-mounted into Docker containers.
3. **Terminal Workspace Creation**: On `terminal:init`, `workspaceSync.js` (`acquire`) validates `projectId`/`userId` via Project Service (`GET /:projectId`), creates `<workspaceRoot>/<userId>/<projectId>` and `.sync-state/<userId>/<projectId>.json`, fetches the File Service manifest (`GET /workspace/:projectId`), materializes missing/updated files, and starts `fs.watch` + a `2000ms` polling loop.
4. **How Terminal Receives Project Files**: Initially via `GET /workspace/:projectId` (metadata + `workspaceRevision`) + `GET /workspace/:projectId/file/:fileId` (content), then every `2000ms` via `syncContext` comparing remote `revision` against the local `.sync-state` baseline.
5. **How Terminal Changes Return to File Service**: `fs.watch` (250ms debounce) or the `2000ms` poll triggers `syncContext`, which computes `localChanges` (`mkdir`, `write`, `delete` with `baseRevision`) and sends them to `POST /workspace/:projectId/sync`. Applied changes emit `terminal:files-changed` over Socket.IO to refresh the frontend Explorer and open editor buffers.
6. **Editor Synchronization**: `useFileTabs.js` loads files via `GET /api/file/:id` (receiving `sourceRevision`), buffers edits in React state + `localStorage` drafts, debounces autosave (`700ms`), and sends `PATCH /api/file/update/:id` with `baseRevision` (receiving `409 FILE_REVISION_CONFLICT` if changed remotely).
7. **AI File Operations**: AI proposals (`backend/services/ai/src/controllers/proposal.controller.js`) snapshot `canonicalRevision`, validate every target path/revision via `assertProposalStillCurrent`, apply sequential File Service REST calls (`createFile`, `updateFile`, `deleteFile`, `createFolder`), and attempt `compensate()` rollback on failure.
8. **File Revision Tracking**: Dual deterministic SHA-256 content hashes (no monotonic integer version counter):
   - Editor/AI: `canonicalFileRevision` (`nexpulse-source-v1\0fileId\0path\0content`).
   - Terminal Sync: `workspaceRevision` (`nexpulse-workspace-v1\0fileId\0type\0path\0encoding\0content`).
9. **Interrupted Synchronization**: `.sync-state/<userId>/<projectId>.json` is written atomically via `writeFile(tmp) -> rename`. Unapplied local edits remain on disk; on next sync, `syncContext` compares disk against baseline and remote, raising `terminal:sync-warning` conflicts rather than silently overwriting.
10. **Service Restart**: `terminal` service `recover()` cleans up dead-instance Redis reservations and orphaned Docker containers (`dockerExecutor.js`). Host workspaces under `NEXPULSE_WORKSPACE_ROOT` remain on disk; the next `terminal:init` loads `.sync-state` and reconciles against MongoDB.
11. **Concurrent Modifications**: Partially protected. Terminal `syncWorkspace` uses `File.updateOne` with `updatedAt` + `content` + `encoding` CAS filters (`409` on race). However, `updateFile` checks `baseRevision` in memory before calling `file.save()` without an atomic filter, leaving a narrow TOCTOU window between two concurrent REST saves.
12. **Temp Workspace Status**: **Intentional Persistent Host Cache (not `os.tmpdir()`)**. `workspaceSync.js` defaults to `path.join(os.homedir(), ".nexpulse", "workspaces")` (configurable via `NEXPULSE_WORKSPACE_ROOT`), intentionally preserving workspaces (and ignored `.git`/`node_modules`) across sessions, while removing them on `404` access revocation.

---

## 2. Current Architecture & Data Flow

```mermaid
flowchart LR
  UI["React / Monaco Editor<br/>(useFileTabs + localStorage)"] -->|"GET/PATCH /api/file<br/>(sourceRevision)"| GW["API Gateway (:8000)"]
  AI["AI Service (:8004)<br/>(AiProposal + compensate)"] -->|"REST + baseRevision<br/>(internalAuth)"| FS["File Service (:8003)"]
  GW -->|"HTTP + x-user-id"| FS
  GW <-->|"Socket.IO + WS<br/>(terminal:files-changed)"| TS["Terminal Service (:8005)"]
  TS <-->|"GET /workspace/:id<br/>POST /workspace/:id/sync<br/>(workspaceRevision)"| FS
  TS <-->|"fs.watch + 2s poll<br/>.sync-state JSON"| HW["Host Workspace<br/>~/.nexpulse/workspaces"]
  HW <-->|"--mount bind:/workspace<br/>(read-only rootfs)"| DC["Docker Container<br/>(non-root, no-new-privs)"]
  FS <-->|"Authoritative CRUD<br/>& CAS updates"| MDB[("MongoDB<br/>files collection")]
```

---

## 3. Authoritative Storage Model

- **Collection**: `files` (`backend/services/file/src/models/file.model.js`).
- **Key Fields**: `owner`, `projectId`, `parentId`, `name`, `type` (`folder` | `file`), `content` (`utf8` or `base64`), `encoding`, `contentType`, `size`, `isDeleted`, `deletedAt`, `deletedBatch`, `timestamps` (`createdAt`, `updatedAt`).
- **Constraints & Indexes**:
  - Unique partial index `{ projectId: 1, parentId: 1, name: 1 }` where `isDeleted: false`.
  - Compound indexes on `{ projectId, owner, isDeleted }`, `{ parentId, owner, isDeleted }`, `{ owner, isDeleted, type }`, `{ owner, deletedBatch }`.
- **Size Limits**: `WORKSPACE_SYNC_MAX_FILES = 400`, `WORKSPACE_SYNC_MAX_FILE_BYTES = 6 MB`, `WORKSPACE_SYNC_MAX_TOTAL_BYTES = 16 MB`, plus optional per-user `STORAGE_QUOTA_BYTES` enforced via Redis distributed lock (`lock:quota:<userId>`).

---

## 4. Synchronization Protocol & Revision Strategy

1. **Terminal Sync (`workspaceSync.js`)**:
   - **Ref-counted `contexts` Map** keyed by `userId:projectId` shares one host directory across multiple sockets for the same user+project, serializing `closePromise` before re-acquisition.
   - **3-Way Reconciliation**: Compares `remoteEntries` (from File Service), `localEntries` (host filesystem scan excluding `.git` & `node_modules`), and `baseline` (`.sync-state`).
   - **Conflict Preservation**: If both remote revision and local `size:mtimeMs` (verified by SHA-256 hash) diverged, `warnConflict()` persists the path in `context.conflicts` and emits `terminal:sync-warning` without overwriting either copy.
   - **Final Sync on Close**: `closeContext()` waits for in-flight syncs and performs a final `syncContext(context, { allowClosing: true })` before releasing.
2. **Editor Sync (`useFileTabs.js`)**:
   - Opens file -> stores `sourceRevision` and `saved` snapshot; caches dirty text in `localStorage`.
   - `700ms` debounced autosave + explicit `Ctrl+S` pass `baseRevision` to `PATCH /api/file/update/:id`. On `409`, buffer enters `"conflict"` state with reload/keep/overwrite UI options.
3. **AI Proposal Sync (`proposal.controller.js`)**:
   - Pre-validates all target `baseRevision`s against `getTree`/`getFile`, applies changes sequentially, and compensates on partial failure.

---

## 5. Security Boundaries

- **Path Traversal & Symlink Defense**: `workspaceSync.js` (`normalizeWorkspacePath`, `safeTarget`, `assertSafeWorkspacePath`) checks every path segment with `lstat` and `realpath` to reject symlinks and `..` escapes; `file.controller.js` (`validateWorkspacePath`, `sanitizeNodeName`) enforces `<= 12` depth and blocks `.` / `..` / `/` / `\` / `\0`.
- **Authorization**: Terminal `acquire` verifies ownership via Project Service (`getProject`) before accessing File Service; every File Service query filters by `{ projectId, owner: userId, isDeleted: false }`.
- **Container Isolation (`dockerExecutor.js`)**: `--read-only` rootfs, `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`, `--user 10001:10001`, `--pids-limit`, `--memory`, `--cpus`, production `--network none` (unless `deployment-managed`).

---

## 6. Identified Bugs & Architectural Risks

1. **TOCTOU Race in `updateFile` (`file.controller.js:440-448, 519`)**: `updateFile` checks `current.sourceRevision !== body.baseRevision` and later executes `await file.save()` without an atomic filter (`_id`, `updatedAt`, `content`). Concurrent editor/AI `PATCH` requests with the same `baseRevision` can overwrite each other.
2. **Missing Atomic Transaction in Multi-File `syncWorkspace` & AI Apply**: `syncWorkspace` loops through `localChanges` applying each operation independently (`File.updateOne` / `create`). A failure mid-batch (e.g., quota or conflict on item 3 of 5) leaves partial state in MongoDB. AI `compensate()` can similarly fail if a concurrent edit occurred mid-apply.
3. **Multi-Instance Host Workspace Split-Brain**: `NEXPULSE_WORKSPACE_ROOT` and `.sync-state` reside on local node disk with an in-memory `contexts` Map. Running `>1` Terminal Service replica without sticky routing + shared POSIX filesystem (or inter-process lock on `.sync-state`) causes divergent local states and `.sync-state` races.
4. **Inconsistent Revision Formats & Skipped Binary Revisions**: `canonicalFileRevision` (`sourceRevision`) excludes `encoding`/`type` and is skipped for `base64` files (`withFileRevision` returns early), whereas `workspaceRevision` hashes both. Additionally, `useFileTabs.js` omits `baseRevision` when `sourceRevision` is empty.
5. **Unpushed `node_modules` / `.git` / `.nexpulse` Ephemerality**: `IGNORED_DIRECTORIES` excludes `node_modules`, `.git`, and `.nexpulse` from MongoDB sync, so installed packages and package-manager caches stay on the host disk.

---

## 7. Focused Implementation Plan

1. **Make `updateFile` Atomic**: Replace `await file.save()` in `backend/services/file/src/controllers/file.controller.js` with `File.findOneAndUpdate` / `File.updateOne` filtering on `{ _id, projectId, owner, isDeleted: false, updatedAt: file.updatedAt, content: file.content }` when `baseRevision` is provided, returning `409 FILE_REVISION_CONFLICT` if `matchedCount === 0`.
2. **Unify Revision Metadata**: Add an explicit monotonic `version` integer (`$inc: { version: 1 }`) or unify `canonicalFileRevision` across all `File` documents (including `base64`), and ensure `useFileTabs.js` always sends `baseRevision` on updates.
3. **Wrap Multi-File Writes in MongoDB Transactions**: Where MongoDB runs as a replica set, execute `syncWorkspace` and AI proposal batches inside a `mongoose.startSession()` transaction so partial batches roll back atomically.
4. **Coordinate Multi-Instance Terminal Workspaces**: Either route `userId:projectId` consistently to one Terminal Service shard (consistent hashing / Redis owner key) or store `.sync-state` in Redis with a distributed per-project workspace lock (`lock:workspace:<userId>:<projectId>`).
5. **Add Concurrency Regression Tests**: Add integration tests verifying simultaneous `updateFile` calls with the same `baseRevision` produce one `200` and one `409`, and partial `syncWorkspace` quota failures do not corrupt baseline state.
