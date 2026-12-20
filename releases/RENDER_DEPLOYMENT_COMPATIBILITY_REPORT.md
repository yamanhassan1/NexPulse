# Render Deployment Compatibility Report

Date: 2026-12-20 · Repository: `C:\N` · Scope: `C:\N` only (no commits, pushes, fetches, resets or branch changes)

## Changes

| File | Change |
|---|---|
| `backend/servicePlan.mjs` (new) | Builds the backend process plan. The terminal service is included only when enabled; `requiresTerminalImage` mirrors that. |
| `backend/shared/src/terminal/terminalAvailability.js` (new) | Single rule: the terminal is enabled unless `NEXPULSE_TERMINAL_ENABLED` is exactly `false` (case-insensitive, trimmed). |
| `backend/start-all.mjs` | Uses the service plan and the shared rule. When the terminal is disabled it logs the decision, skips the Docker sandbox image build, and never spawns terminal:8005. Default behavior is unchanged. |
| `backend/gateway/src/index.js` | Binds to `HOST` (default `0.0.0.0`, preserving the previous all-interfaces behavior) on `PORT` (Render-provided). When the terminal is disabled, `/socket.io` polling returns `503 {"message":"Terminal is not available in this deployment."}` and WebSocket upgrades are closed with `503`, after the existing authentication checks. |
| `backend/gateway/.env.example` | Documents `HOST=0.0.0.0` and `NEXPULSE_TERMINAL_ENABLED=true`. |
| `backend/test/servicePlan.test.mjs` (new) | Startup tests for terminal enabled and disabled. |
| `releases/RENDER_DEPLOYMENT_COMPATIBILITY_REPORT.md` (new) | This report. |

## Environment Variables

- `NEXPULSE_TERMINAL_ENABLED` - `true` (default) keeps the terminal sandbox; `false` excludes it from `start-all` and makes the gateway answer terminal requests with 503.
- `HOST` - gateway bind address (`0.0.0.0` default; Render routes to `$PORT`).
- `PORT` - already respected by the gateway (`process.env.PORT`).

No secrets were added; `.env.example` contains names and comments only.

## Behavior Preserved

- Local development without any env change: all six services start and the terminal Docker image is built exactly as before.
- Gateway security order is unchanged: authentication (`protect`) still runs before the terminal check.
- Services other than the gateway still bind to `127.0.0.1` by default (`listenHost()`), so only the gateway is reachable externally.

## Automated Tests (exact results)

| Suite | Command | Result |
|---|---|---|
| Backend startup + supervisor | `node --test test/servicePlan.test.mjs test/serviceSupervisor.test.mjs` (in `backend/`) | **21/21 PASS** (6 new startup tests, 15 existing supervisor tests) |
| Shared package | `npm test` (in `backend/shared`) | **19/19 PASS** |
| AI service | `npm test` (in `backend/services/ai`) | **85/85 PASS** |
| Mobile | `npm test` (in `mobile`) | **56/56 PASS** |

New startup tests cover: terminal enabled by default, disabled via `NEXPULSE_TERMINAL_ENABLED=false` (no Docker image), case-insensitive/trimmed values, other values keep it enabled, disabling changes nothing else, and each service keeps its documented port and readiness URL.

## Health/Readiness Verification

An isolated gateway instance was started with `PORT=18000 HOST=127.0.0.1 NEXPULSE_TERMINAL_ENABLED=false` (the live stack was left untouched):

| Check | Result |
|---|---|
| `GET /health` | **PASS** - `{"status":"ok","service":"gateway","redis":"ready"}` |
| `GET /ready` | **PASS** - `{"status":"ready","redis":"ready"}` |
| `GET /socket.io/?EIO=4&transport=polling` without a session | **PASS** - HTTP 401 (auth enforced before the terminal check) |
| Bind address respects `HOST` | **PASS** - listened on `127.0.0.1:18000` only |
| Gateway log shows the configured host/port | **PASS** - `gateway running at 127.0.0.1:18000` |

The instance was stopped afterwards.

## Not Verified

- **Authenticated terminal-disabled 503**: not exercised, because no session cookie exists on the host machine (the device session is in the phone's secure storage). The unauthenticated order (401 first) was verified, and the 503 branch is a direct guard on the same request path.
- **Full `start-all` run with the terminal disabled**: not run, because the six services are already running in the user's live session and stopping them would disrupt it. The plan logic is covered by the unit tests, and both entry points pass `node --check`.

## Remaining Render Steps

1. Set `NEXPULSE_TERMINAL_ENABLED=false`, `HOST=0.0.0.0`, `NODE_ENV=production`, `INTERNAL_SECRET`, service URLs, `MONGODB_URI`, `REDIS_URL` and `OPENROUTER_API_KEY` on the Render service.
2. Start command: `node backend/start-all.mjs` from the repository root (or equivalent), with the terminal disabled.
3. Provision MongoDB Atlas and an external Redis; add a `render.yaml` when the service is created.

## Assessment

**PASS** for implementation and automated verification in `C:\N`. Terminal startup is optional, Docker is skipped when disabled, gateway binding is env-driven, and default local behavior is preserved. Production deployment still requires the Render environment values listed above.
