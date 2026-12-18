# API Reference

The public API is the gateway at `http://localhost:8000` in development. All
five backend services are internal and should not be called directly.

Request and response bodies are JSON except for the streamed AI endpoint.
Errors use:

```json
{ "message": "A short, human-readable reason" }
```

## API surface

```mermaid
flowchart LR
    C["Client"] -->|"/api/auth/*"| G["Gateway :8000"]
    C -->|"/api/project/*"| G
    C -->|"/api/file/*"| G
    C -->|"/api/ai/*"| G
    C -->|"/api/me"| G
    G -->|"proxy"| A["Auth :8001"]
    G -->|"protect + proxy"| P["Project :8002"]
    G -->|"protect + proxy"| F["File :8003"]
    G -->|"protect + stream proxy"| I["AI :8004"]
    G -->|"local"| M["/api/me"]
```

## Authentication

Two different credentials are used:

| Stage | Credential | Sent where |
| --- | --- | --- |
| Login | Firebase ID token in the JSON body | `POST /api/auth/login` |
| Every request after login | Session cookie (`session=<uuid>`) | Automatically by the browser |

The session cookie is `httpOnly`, so JavaScript cannot read it. The frontend's
axios client uses `withCredentials: true`, which is why the browser sends it.

Protected endpoints return `401` when the cookie is missing or the session is
unknown, and `503` when Redis cannot be reached.

## Gateway endpoints

### `POST /api/ai/chat`

Streams an assistant response as Server-Sent Events. The signed-in user's
project context and recent conversation are sent in the request body.

**Request body**

```json
{
  "projectId": "<project-id>",
  "message": "Explain this project",
  "history": [{ "role": "user", "content": "..." }]
}
```

The stream emits `start`, `message`, tool activity, `done`, or `error` events.
The internal AI service defaults to port `8004` (`AI_SERVICE` can override it).
Configure `OPENROUTER_API_KEY` in the AI service environment to enable model
requests.

### `GET /`

Health check.

**Response `200`**

```json
{ "status": "ok", "service": "gateway", "redis": "ready" }
```

### `GET /health`

Same as `GET /`.

### `GET /ready`

Readiness probe. Returns `200` when Redis is ready and `503` when it is not.

**Response `200`**

```json
{ "status": "ready", "redis": "ready" }
```

**Response `503`**

```json
{ "status": "not_ready", "redis": "unavailable" }
```

### `POST /api/auth/login`

Rate-limited to 30 attempts per IP per 15 minutes.

**Request body**

```json
{ "token": "<firebase-id-token>" }
```

**Responses**

| Status | Body | Meaning |
| --- | --- | --- |
| `200` | `{ "_id", "name", "email", "avatar" }` | Login succeeded and a session cookie was set. |
| `400` | `{ "message": "Token is required" }` | Body missing or `token` is not a string. |
| `401` | `{ "message": "Invalid token" }` | Token verified but had no uid/email. |
| `409` | `{ "message": "Login failed" }` | Duplicate user race. |
| `429` | `{ "message": "Too many login attempts. Try again later." }` | More than 30 attempts in 15 minutes from this IP. |
| `500` | `{ "message": "Login failed" }` | Token verification or server failure. |
| `503` | `{ "message": "Could not create session. Try again." }` | Redis could not save the session. |

The login is not considered successful unless the session is saved.

### `POST /api/auth/logout`

Deletes the Redis session named by the `session` cookie and clears the cookie.

It is a `POST`, not a `GET`, so a cross-site `<img>` or link cannot sign the user
out. Combined with the gateway's origin check, only the configured frontend can
trigger it.

**Response `200`**

```json
{ "message": "Logout Successfully" }
```

If Redis is unavailable, the cookie is still cleared but the server-side session
may remain until it expires.

### `GET /api/me`

Protected. Restores the signed-in user from the session.

**Response `200`**

```json
{
  "_id": "663f...",
  "name": "Ada Lovelace",
  "email": "ada@example.com",
  "avatar": "https://..."
}
```

**Errors**

| Status | Body |
| --- | --- |
| `401` | `{ "message": "unauthorized" }` (no cookie) |
| `401` | `{ "message": "session not found" }` (unknown/expired session, or corrupt JSON) |
| `503` | `{ "message": "Session store unavailable" }` (Redis error) |

## Project endpoints

All project endpoints are protected by the gateway's `protect` middleware. The
gateway forwards the user id as `x-user-id`. The project service returns `401`
with `{ "message": "userid is required" }` only if that header is missing, which
means the request bypassed the gateway.

### `GET /api/project`

List all projects owned by the signed-in user, newest `updatedAt` first.

**Response `200`**

```json
[
  {
    "_id": "6640...",
    "owner": "663f...",
    "name": "Website redesign",
    "description": "Marketing site refresh",
    "starred": false,
    "lastOpenedAt": "2026-10-29T10:00:00.000Z",
    "createdAt": "2026-10-28T09:00:00.000Z",
    "updatedAt": "2026-10-29T10:00:00.000Z",
    "__v": 0
  }
]
```

The list is cached for 5 minutes under `projects-<userId>`.

### `GET /api/project/starred`

List only projects where `starred` is `true`, newest `updatedAt` first.

**Response `200`**: same shape as the list above.

Cached for 5 minutes under `starred-projects-<userId>`.

### `POST /api/project`

Create a project.

**Request body**

```json
{
  "name": "Website redesign",
  "description": "Marketing site refresh"
}
```

- `name` is required, trimmed, max 120 characters.
- `description` is optional, trimmed, max 2000 characters.

**Response `201`**

```json
{
  "_id": "6640...",
  "owner": "663f...",
  "name": "Website redesign",
  "description": "Marketing site refresh",
  "starred": false,
  "lastOpenedAt": "2026-10-29T10:00:00.000Z",
  "createdAt": "2026-10-29T10:00:00.000Z",
  "updatedAt": "2026-10-29T10:00:00.000Z",
  "__v": 0
}
```

**Errors**

| Status | Body |
| --- | --- |
| `400` | `{ "message": "Project name is required" }` |
| `400` | Mongoose validation message |
| `401` | `{ "message": "userid is required" }` |

### `GET /api/project/:id`

Fetch one project owned by the signed-in user.

- Updates `lastOpenedAt` to now.
- Invalidates both list caches.

**Response `200`**: the project document.

**Errors**

| Status | Body |
| --- | --- |
| `400` | `{ "message": "Invalid id" }` |
| `404` | `{ "message": "Project not found" }` |

A valid id owned by another user also returns `404`.

### `PATCH /api/project/star/:id`

Toggle the project's `starred` flag.

Alias: `PATCH /api/project/:id/star`.

**Response `200`**: the updated project document.

**Errors**

| Status | Body |
| --- | --- |
| `400` | `{ "message": "Invalid id" }` |
| `404` | `{ "message": "Project not found" }` |

### `DELETE /api/project/:id`

Delete a project owned by the signed-in user.

**Response `200`**: the deleted project document.

**Errors**

| Status | Body |
| --- | --- |
| `400` | `{ "message": "Invalid id" }` |
| `404` | `{ "message": "Project not found" }` |

## Status codes used

| Status | Meaning in this API |
| --- | --- |
| `200` | Success. |
| `201` | Project created. |
| `400` | Missing/invalid input, invalid ObjectId, or Mongoose validation. |
| `401` | Not signed in, invalid session, invalid token payload, or missing internal user header. |
| `404` | Unknown route, or project not found / not owned by this user. |
| `409` | Duplicate user on first login or a file operation conflict. |
| `429` | Login or write rate limit exceeded. |
| `403` | Unsafe request rejected by the gateway's origin check. |
| `413` | Request or project export exceeds a configured size limit. |
| `500` | Unexpected server error. Details are logged, not returned. |
| `503` | Gateway could not reach Redis while checking the session. |

## Example requests with curl

Health:

```bash
curl http://localhost:8000/
```

Protected route without a cookie:

```bash
curl -i http://localhost:8000/api/project
```

Expected:

```http
HTTP/1.1 401 Unauthorized
Content-Type: application/json

{ "message": "unauthorized" }
```

Using a session cookie captured from the browser dev tools:

```bash
curl http://localhost:8000/api/project \
  -H "Cookie: session=<uuid>"
```

Create a project:

```bash
curl -X POST http://localhost:8000/api/project \
  -H "Content-Type: application/json" \
  -H "Cookie: session=<uuid>" \
  -d '{"name":"My project","description":"Notes"}'
```

Toggle a star:

```bash
curl -X PATCH http://localhost:8000/api/project/star/<projectId> \
  -H "Cookie: session=<uuid>"
```

Delete a project:

```bash
curl -X DELETE http://localhost:8000/api/project/<projectId> \
  -H "Cookie: session=<uuid>"
```

## Internal service endpoints

These are internal service routes, not part of the public API. Each service
requires the matching `x-internal-secret` when configured; production requires
that secret. Do not expose these services.

| Service | Method and path | Notes |
| --- | --- | --- |
| Auth | `POST /login` | Same body as the gateway login. |
| Auth | `POST /logout` | Reads and clears the session cookie. |
| Auth | `GET /` and `/health` | Health. |
| Project | `POST /` | Requires `x-user-id`. |
| Project | `GET /` | Requires `x-user-id`. |
| Project | `GET /starred` | Requires `x-user-id`. |
| Project | `GET /:id` | Requires `x-user-id`. |
| Project | `PATCH /star/:id` | Requires `x-user-id`. |
| Project | `PATCH /:id/star` | Requires `x-user-id`. |
| Project | `DELETE /:id` | Requires `x-user-id`. |
| Project | `GET /health` | Health. |
| File | `GET /health` | Health. |


## Preview endpoints

All preview endpoints are protected by the gateway and scoped to the signed-in
user's project. The preview service reads project files through the internal
file service and runs project code in a per-user/project workspace.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/preview/projects/:projectId/analysis` | Analyze files and supported run options. |
| `GET` | `/api/preview/projects/:projectId/session` | Get preview session state. |
| `POST` | `/api/preview/projects/:projectId/start` | Start the preview; dependency installation requires explicit authorization. |
| `POST` | `/api/preview/projects/:projectId/ai/generate` | Generate from a built-in prompt-matched template; no external AI model is called. |
| `DELETE` | `/api/preview/projects/:projectId/session` | Stop preview processes. |
| `POST` | `/api/preview/projects/:projectId/services/:serviceId/restart` | Restart a frontend or backend process. |
| `GET` | `/api/preview/projects/:projectId/services/:serviceId/logs` | Read bounded process logs. |

## Project rename

### `PATCH /api/project/:id`

Protected. Renames a project, then best-effort renames its root folder so the
explorer and the top bar agree.

**Request body**

```json
{ "name": "New name" }
```

| Status | Body | When |
| --- | --- | --- |
| `200` | project document | Renamed |
| `400` | `{ "message": "Project name is required" }` | Empty / non-string name |
| `400` | `{ "message": "Name is too long" }` | Over 120 characters |
| `404` | `{ "message": "Project not found" }` | Not yours, or already deleted |

## File endpoints

All live under `/api/file`, are protected, and take the owner from the session —
the service never trusts a client-supplied owner.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/create-root-folder` | Create the project root folder |
| `POST` | `/create-folder` | Create a folder inside a parent |
| `POST` | `/create-file` | Create a file inside a parent |
| `GET` | `/tree/:projectId` | Nested tree, without file content |
| `GET` | `/:id` | One file, including its content |
| `GET` | `/:id/raw` | Raw bytes with the stored content type |
| `GET` | `/export/:projectId` | Every file with content, for a local export |
| `PATCH` | `/update/:id` | Rename, or change content/language |
| `PATCH` | `/project-root/:projectId` | Rename the root folder |
| `DELETE` | `/:id` | Soft-delete a node and its descendants |
| `PATCH` | `/restore/:batchId` | Undo that delete |
| `DELETE` | `/project/:projectId` | Soft-delete every file in a project |
| `PATCH` | `/move` | Move a node into another folder |
| `POST` | `/copy` | Deep-copy a node, auto-renamed |
| `POST` | `/import` | Bulk-create a tree of text files |

`DELETE /:id` returns the batch id that undoes it:

```json
{ "message": "Deleted successfully", "deletedCount": 3, "batchId": "ba7c…" }
```

Every node removed by one action shares that batch id, so a folder and everything
inside it come back together from `PATCH /restore/:batchId`. The restore answers
`409` if a replacement with the same name was created in the meantime, because
the unique index on `(projectId, parentId, name)` would otherwise be violated.

### `GET /api/file/export/:projectId`

Returns the whole project as `{ project, files: [{ path, content, encoding,
contentType, size }] }`, with paths built from the folder chain (for example
`NexPulse/src/App.jsx`). Text files carry `encoding: "utf8"`; binaries carry
base64 and `encoding: "base64"`, so the client can rebuild the exact bytes.

Capped at 2,000 entries and 32 MB; larger projects answer `413`. The browser
turns this into a `.zip` locally — the server never produces archives.

## Moving, copying and importing

### `PATCH /api/file/move`

```json
{ "id": "<node>", "parentId": "<folder>" }
```

Moves a file or folder, with its whole subtree, into another folder of the same
project. The service refuses to move the project root, refuses a folder into
itself or a descendant (it walks the target's ancestors to prove there is no
cycle), and answers `409` when the target already holds an item with that name.

### `POST /api/file/copy`

```json
{ "id": "<node>", "parentId": "<folder>" }
```

Deep-copies a node and every descendant, then returns
`{ "root": {...}, "createdCount": 12 }`. The copy is renamed automatically
(`App.jsx` → `App copy.jsx` → `App copy 2.jsx`) so the unique index is never
violated.

### `POST /api/file/import`

```json
{
  "projectId": "<project>",
  "parentId": "<folder, optional>",
  "files": [{ "path": "src/components/App.jsx", "content": "…" }]
}
```

Creates a tree in one request — this is how a folder dragged in from the user's
computer becomes project content. `parentId` defaults to the project root.
Missing folders along `path` are created. Existing files at the same path are
updated in place. Paths are normalised (`\` → `/`), rejected on `..`, and capped
at 12 segments and 255 characters per name.

Each entry carries its own storage form:

```json
{
  "path": "assets/logo.png",
  "content": "iVBORw0KGgo…",
  "encoding": "base64",
  "contentType": "image/png"
}
```

- `encoding: "utf8"` (default) stores the string as-is; `size` is its byte length.
- `encoding: "base64"` stores binary in `content`; `size` is the **decoded** length,
  and `GET /:id/raw` serves it with `Content-Type`.
- Limits: 400 files, 16 MB total, 6 MB per file, 25 MB request body.

Binary is base64 inside the document, so it is capped by MongoDB's 16 MB
document size. That covers images, fonts, PDFs and small archives; video belongs
in object storage, not here.

The response reports `{ created, updated, skipped }`.

## Cross-site request protection

Unsafe methods (`POST`, `PATCH`, `PUT`, `DELETE`) that carry an `Origin` header not
matching `FRONTEND_URL` are rejected:

```json
{ "message": "Cross-site request blocked" }
```

with status `403`. Browsers always send `Origin` on cross-origin unsafe requests,
so this blocks CSRF without a token round-trip, even though the session cookie is
`SameSite=None` in production. Requests with no `Origin` at all (curl, health
checks, the project → file service hop) are allowed.

## What is not in the API

- No project description update (name only).
- No project-wide pagination on the dashboard - the dashboard filters in the browser (project-wide text search is available through the file service).
- No account deletion.
- No sharing, roles, or collaboration.
- File revisions are tracked; stale writes are rejected with HTTP 409 instead of last-write-wins.
- No refresh-token endpoint.

See [Roadmap](../roadmap.md) for the planned direction.

## Git and project search (RC1)

Both surfaces are project-scoped, require the gateway session cookie, and return
`404` for projects the caller does not own. Routes are served by the file service
through the gateway under `/api/file`.

### Git source control

| Method | Path | Body / query | Purpose |
| --- | --- | --- | --- |
| GET | `/api/file/git/:projectId/status` | - | Branch, ahead/behind, staged/unstaged/untracked/conflicted |
| GET | `/api/file/git/:projectId/diff` | `?path=&staged=true` | Truncated unified diff |
| GET | `/api/file/git/:projectId/history` | - | Last 50 commits |
| GET | `/api/file/git/:projectId/branches` | - | Branches + current |
| GET | `/api/file/git/:projectId/remotes` | - | Remote names with redacted URLs |
| POST | `/api/file/git/:projectId/init` | - | Initialize the repository |
| POST | `/api/file/git/:projectId/stage` | `{paths: string[]}` | Stage paths |
| POST | `/api/file/git/:projectId/unstage` | `{paths: string[]}` | Unstage paths |
| POST | `/api/file/git/:projectId/commit` | `{message}` | Commit staged changes (blocked while conflicted) |
| POST | `/api/file/git/:projectId/branches` | `{name}` | Create a branch |
| DELETE | `/api/file/git/:projectId/branches/:branchName` | URL-encoded name | Safe branch delete |
| POST | `/api/file/git/:projectId/checkout` | `{branch}` | Switch branch (clean tree) and mirror files |
| POST | `/api/file/git/:projectId/merge` | `{branch}` | Merge; conflicts are mirrored with markers |
| POST | `/api/file/git/:projectId/merge/abort` | - | Abort and restore pre-merge files |
| POST | `/api/file/git/:projectId/conflicts/resolve` | `{path, strategy: ours\|theirs\|both}` | Resolve one conflict |
| POST | `/api/file/git/:projectId/remotes` | `{name, url}` | Add/update a remote |
| DELETE | `/api/file/git/:projectId/remotes/:name` | - | Remove a remote |
| POST | `/api/file/git/:projectId/fetch` | `{remote}` | Fetch |
| POST | `/api/file/git/:projectId/push` | `{remote}` | Push current branch |
| POST | `/api/file/git/:projectId/pull` | `{remote}` | Fast-forward pull and mirror files |

Git metadata lives outside the project files (`~/.nexpulse/git/<projectId>`), working
trees are materialized from MongoDB, commands run through `execFile` with validated
arguments, and remote operations revalidate the URL and DNS at connection time.
Errors: `400` invalid input, `404` project/branch/remote not found, `409` Git state
conflict (dirty tree, unresolved conflicts, non-fast-forward), `413` project too large.

### Project-wide search and replace

| Method | Path | Body / query | Purpose |
| --- | --- | --- | --- |
| GET | `/api/file/search/:projectId` | `q`, `caseSensitive`, `wholeWord`, `regex`, `extensions`, `directory`, `limit`, `offset` | Matches with file path, line, column and preview |
| POST | `/api/file/search/:projectId/replace` | `{q, replacement, mode: one\|all, fileId?, line?, column?, matchText?, ...filters}` | Replaces text; stale results return `409` |

Search skips excluded directories, sensitive files, binaries and files over 2 MB, caps
files/matches and enforces a wall-clock deadline with regular-expression validation.
