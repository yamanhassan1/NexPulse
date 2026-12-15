# NexPulse Repository Audit and Baseline

Audit date: 2026-12-06 (this pass re-ran structure review, baseline checks, and
runtime probes; supersedes the numbers recorded by the first audit pass where
they have since drifted)

## Scope and method

This audit covers the checked-in source and the current local development
environment of the NexPulse repository. Secret-bearing `.env` files and the
Firebase service-account key were not read; Git ignore rules cover them.

The pass also re-verified the frontend module pipeline and browser-level
behavior that were in scope of the ongoing `SignIn.jsx` dynamic-import failure
investigation, and re-ran the available baseline checks (lint, unit tests, build,
E2E) so that the audit reflects the repository as it stands right now rather than
as it was at the time of the earlier phase documents.

## Actual architecture

```text
Browser (React + Vite dev server :5173)
  -> HTTP API and Socket.IO through the API Gateway (:8000)
  -> Firebase Authentication (Google / email + password)

Gateway (:8000)            Auth (:8001)            Project (:8002)       File (:8003)
  -> auth service           -> Firebase Admin,       -> MongoDB, Redis      -> MongoDB,
    (cookie checks,           MongoDB, Redis          cache, ownership     workspace,
     CSRF, CORS, rate          sessions                                       storage,
     limits, proxies)        -> /login, /logout,      (internal,            (internal,
                                 /me)                                     protected)
  -> project service
  -> file service
  -> AI service (:8004)     Terminal (:8005)
      -> OpenRouter/Lang      -> Socket.IO + node-pty
        Chain                   -> Docker executor        -> Docker container
                                 -> Redis reservations
MongoDB: durable user, project, file records
Redis: cookie sessions, cache, terminal reservations

Frontend (Vite dev :5173, production build in frontend/dist)
  Browser -> direct HTTP to gateway (VITE_SERVER_URL=http://localhost:8000)
```

The five backend services are `auth`, `project`, `file`, `ai`, and `terminal`.
There is no `backend/services/preview` directory in the current repository.
Services use internal authentication and generally bind to loopback; the
gateway is the browser-facing backend. The browser's Socket.IO route is
authenticated at the gateway and forwarded to the terminal service.

## Service responsibility table

| Service | Port | Responsibility | Auth boundary |
| --- | ---: | --- | --- |
| Gateway | 8000 | Browser-facing API: CORS, cookie parsing, CSRF origin check, request IDs, rate limits, service proxies, session gate | Public `/api/auth/*`; protected mounts + `/api/me` behind `protect` |
| Auth | 8001 | Firebase Admin token verification, user records, Redis-backed HTTP-only sessions | Internal only (shared secret / open dev mode) |
| Project | 8002 | Project CRUD, ownership scoping, Redis cache | Internal only; called by gateway with `protect` |
| File | 8003 | File/workspace storage, import/export/sync | Internal only; called by gateway with `protect` |
| AI | 8004 | LangChain/LangGraph agent, chat streaming, proposals, models | Internal only; called by gateway with `protect` |
| Terminal | 8005 | Socket.IO control plane + node-pty + Docker executor, governance | Internal only; gateway `/socket.io` behind `protect` |

## Service dependency map and startup lifecycle

Startup: `backend/start-all.mjs` (now delegating to `backend/serviceSupervisor.mjs`)
builds the terminal image, starts the independent backend services
concurrently, waits for each `/ready` endpoint, then starts the gateway and waits
for readiness.

Runtime: supervisor checks readiness, applies bounded restarts after repeated
failures, awaited graceful shutdown, non-zero exit on startup/fatal failure.

Known lifecycle state at audit time: startup and readiness are implemented with
fail-fast startup and bounded runtime restarts (Phase 1); terminal governance
(Phase 2), workspace sync recovery (Phase 1), and responsive/accessibility work
(Phase 3) have landed. Details live in `docs/engineering/SERVICE_LIFECYCLE.md`,
`docs/engineering/STARTUP_AND_SHUTDOWN.md`, and `docs/engineering/TERMINAL_GOVERNANCE.md`.

## Terminal execution architecture

Docker executor with memory/CPU/PID/root-storage/tmpfs/capability/user-isolation
limits; Redis Lua reservations for per-user and aggregate session budgets;
idle timeout (30 min) with reconnect grace (5 min); max session duration;
`/metrics` telemetry; dev `bridge` / production `none` network policy with
deployment-managed egress acknowledgement.

## Workspace synchronization and storage

Workspace state format v2 with v1 recovery; conflict persistence; serialized
acquisition/final sync; symlink rejection; bounded sync/import limits (400 files,
16 MiB total, 6 MiB per file); per-user storage quota with Redis lock; export
limits (2,000 files, 32 MiB); gateway JSON body limit 25 MiB.

## Authentication and authorization

Gateway: `protect` (Redis session cookie, UUID session id, session payload
validation) on protected mounts and `/api/me`; public `/api/auth` proxy for login.
CSRF: `csrfGuard` (safe methods + no-origin allowance for non-browser clients).
CORS: exact-origin allow-list from `FRONTEND_URL` with credentials. Internal
services: shared-secret `internalAuth` (fail closed in production).

## Frontend module loading, Vite, and the SignIn incident context

- Vite 8.3.4 (`@vitejs/plugin-react` 6, `@tailwindcss/vite`); no `server.proxy`, no
  `base`, no custom middleware in `frontend/vite.config.js`; production build uses
  manual vendor chunk splitting.
- Dev server: `vite --port 5173 --strictPort --host`; SPA fallback present via Vite
  default (history fallback to `index.html` for non-asset GETs).
- API base: `VITE_SERVER_URL=http://localhost:8000` (gateway); axios client with
  `withCredentials: true`, 10s timeout, 401 interceptor (auth probes excluded).
- Routes: `/signin` public, `/` and `/project/:id` protected, `/terms`,
  `/privacy`, `*` public; all pages lazy-loaded through `React.lazy` +
  `Suspense` with `PageLoader`.

Browser-level verification performed during this audit pass against the running
Vite dev server and backend stack:

| Check | Result |
| --- | --- |
| `GET /signin` | 200, `text/html` (SPA document) |
| `GET /src/app/main.jsx` | 200, `text/javascript` |
| `GET /src/pages/SignIn.jsx` | 200, `text/javascript` |
| Dynamic-import dependencies of `SignIn.jsx` (config/firebase, features/login, redux/userSlice, components, utils) | 200, `text/javascript` |
| Browser navigation to `/signin` | SignIn rendered (Welcome to NexPulse heading, email/password form, Google button) |
| Browser navigation to `/` (unauthenticated) | Redirected to `/signin`; SignIn rendered through lazy import |
| Browser navigation to `/terms`, `/privacy`, unknown route | Rendered via lazy chunks |
| `GET /api/me` (no session) | 401, `application/json`, `{ "message": "unauthorized" }` |

Conclusion recorded for the incident context: with the current working tree and
running services, the Vite module pipeline serves `/src/**` JavaScript modules
correctly and the SignIn lazy route loads and renders for unauthenticated users.
The 401 observed in the browser console during these checks was the expected
unauthenticated session probe (`GET /api/me` through the gateway), returned as
JSON by the gateway's `protect` middleware. No HTML or 401 was returned for the
module request itself in this pass.

## Baseline results (this audit pass)

| Check | Result |
| --- | --- |
| Frontend `npm run lint` | **FAILED** — 1 error, 1 warning (see below) |
| Frontend `npm test` | 148 passed, 0 failed |
| Repository Node test run (`node --test --test-force-exit --test-timeout=30000`) | 242 passed, 0 failed |
| Shared package tests | 19 passed |
| File service tests | 11 passed |
| Terminal service tests | 17 passed |
| AI service tests | 35 passed |
| Frontend production build | Passed; Vite advisory: chunks over 500 kB |
| Browser E2E (`npx playwright test`) | **Failed at suite setup** — `EADDRINUSE 127.0.0.1:8001`; 1 failed, 4 did not run |
| Backend readiness (current environment) | Gateway, auth, project, file, AI and terminal all `/health` + `/ready` 200; `/api/me` unauth 401 JSON |
| Terminal Docker runtime | Ready (`container: ready`) at audit time |
| Backend lint / type checking | Not configured |
| CI workflow | Present at `.github/workflows/ci.yml` |

Frontend lint failures (confirmed this pass, contradicting the earlier audit
note):

- `frontend/src/components/dashboard/DashboardHeader.jsx:10:7` — error
  `react-hooks/set-state-in-effect`: `setShowOnboarding` called synchronously in
  the `useEffect` body. Fix: derive onboarding visibility from state/external
  store rather than setting state in an effect.
- `frontend/src/hooks/useFileTabs.js:447:5` — warning
  `react-hooks/exhaustive-deps`: missing dependency `projectId`.

## Identified risks

### Confirmed in this pass

1. Frontend lint gate currently red (1 error, 1 warning) — CI frontend job runs
   lint, so CI would fail until fixed.
2. Browser E2E cannot run in the current local environment while the long-running
   dev backend stack holds ports 8001-8005; the Playwright suite spawns its own
   backend children and hit `EADDRINUSE` on 8001. Suite never reached test bodies.
3. Prior audit notes were partially stale at the time of this pass (CI existence,
   terminal runtime state, frontend lint result).

### Potential / known

1. Production chunk-size advisories (editor.api ~2.7 MB, Monaco ~1.3 MB, TS worker
   ~6.9 MB, ProjectPage ~0.5 MB, ProjectTerminal ~0.43 MB) — advisory only; lazy
   loading exists.
2. AI service test requires `--test-force-exit` in some environments (open Redis
   handle); repository command already uses force-exit.
3. Docs drift: `docs/concepts/architecture.md` mentions a preview service and
   assigns preview+AI to port 8004; actual services are AI on 8004 and terminal on
   8005; `docs/backend/security.md` has stale Redis exposure/service-port
   statements.
4. No backend lint/type-check scripts exist (by design; not invented).

## Prioritized implementation plan

| Order | Work | Status |
| --- | --- | --- |
| P0 | Fix frontend lint error in `DashboardHeader` (+ resolve warning) | **Open** — confirmed failure |
| P0 | Make E2E runnable (free backend ports / isolate) and re-run full E2E | **Open** — blocked by port conflict in local env; CI has no E2E job |
| P1 | Re-verify SignIn module loading end-to-end in browser after fixes | In progress / re-runnable |
| P1 | CI alignment: backend job test scope (`node --test` currently discovers across repo) | Open |
| P2 | Chunk-size/code-splitting follow-ups | Open (advisory) |
| P2 | Documentation drift cleanup (architecture, security, terminal naming) | Open |

## Restrictions compliance for this audit

- No application behavior was modified.
- No refactoring was performed.
- No dependencies were installed.
- No architecture was invented; findings reflect the existing repository.
- Confirmed issues are distinguished from potential risks.

## Proposed implementation sequence (next steps)

1. Resolve the confirmed frontend lint failure (DashboardHeader effect/setState,
   useFileTabs dependency) so `npm run lint` and the CI frontend job pass again.
2. Re-run frontend unit tests and production build after any frontend change.
3. Clear port conflicts (or stop the dev stack) and re-run the Playwright E2E suite
   to get a clean baseline for the SignIn/protected-route scenarios.
4. Refresh stale documentation (architecture/security) against current service
   reality.
5. Return to the SignIn dynamic-import/401 fix work: Phase 5 (fix) and Phase 6
   (regression testing) of the incident task, then final browser verification of
   the SignIn route.

The audit is complete; implementation phases beyond this point were proposed
only and no further implementation work was started under this instruction.
