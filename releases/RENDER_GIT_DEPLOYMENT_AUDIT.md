# Render Git Deployment Readiness Audit

Date: 2026-12-20 · Repository: `C:\N` · Mode: read-only audit (no files, commits or branches changed)

## 1. Repository Identity and Git State

| Item | Value |
|---|---|
| Remote | `origin` → `https://github.com/yamanhassan1/NexPulse.git` (fetch + push) |
| Current branch | `main` |
| HEAD commit | `106df1f` - "docs: RC1 documentation update - Git, search, sync, mobile architecture, readiness" |
| `git status --short --branch` | `## main` plus 38 uncommitted entries (below) |
| Local commits not on remote | **0** (`origin/main..HEAD` = 0) |
| Remote commits not local | **0** (`HEAD..origin/main` = 0), based on the last fetched refs; no fetch was run during this audit |

## 2. GitHub Synchronization Status

- All committed history is in sync with `origin/main` at the last fetched state.
- **None of the recent work is on GitHub**: the AI workspace redesign, backend
  empty-response/model-catalogue fixes, navigation typing and the new reports are all
  uncommitted local changes.
- A second working copy of the project exists outside this repository
  (`C:\NexPulse`) and was **not** accessed.
- Nothing was committed, pushed, pulled, merged, reset, rebased, stashed, cleaned or
  checked out during this audit.

## 3. Uncommitted Work Inventory

21 modified files + 16 untracked entries (38 total):

**Modified - backend AI**
- `backend/services/ai/src/controllers/ai.controller.js`
- `backend/services/ai/src/graph/graph.js`, `src/graph/tools.js`
- `backend/services/ai/src/utils/llm.js`
- `backend/services/ai/test/chatModel.test.js`, `test/models.test.js`

**Modified - mobile**
- `mobile/src/screens/AiAssistantScreen.tsx` (redesign)
- `mobile/src/screens/{Activity,CodeEditor,FileExplorer,Home,Preview,ProjectSearch,ProjectWorkspace,Projects,SignIn,SourceControl,Terminal}Screen.tsx`
- `mobile/src/components/{BottomWorkspaceNavigation,PrimaryButton,ThemePickerModal}.tsx`
- `mobile/src/types/api.ts`

**Untracked**
- `backend/services/ai/src/utils/requestIntent.js`, `responseOutcome.js`
- `backend/services/ai/test/requestIntent.test.js`, `responseOutcome.test.js`
- `mobile/src/components/{AiCodeBlock,BottomSheet,Chip}.tsx`
- `mobile/src/hooks/`, `mobile/src/navigation/types.ts`
- `mobile/src/utils/{aiWorkspace,relativeTime}.ts`
- `mobile/src/__tests__/{aiWorkspace,relativeTime}.test.ts`
- `releases/AI_WORKSPACE_FINALIZATION_REPORT.md`, `releases/RC1_AUTHENTICATED_MOBILE_TEST_REPORT.md`, `releases/screenshots/`

## 4. Security Findings

| Check | Result |
|---|---|
| Tracked `.env` files | **None** - only `.env.example` templates are tracked (`.gitignore` covers `.env` and `.env.*`) |
| Firebase service account key | `backend/services/auth/serviceAccountKey.json` exists on disk, is **ignored** (`serviceAccountKey*.json`), not tracked |
| Android signing material | `mobile/android/app/debug.keystore` is ignored (`*.keystore`) |
| Firebase Android config | `mobile/android/app/google-services.json` is ignored |
| Keys/certs | `.gitignore` covers `*.pem`, `*.key`, `*.p12`, `*.p8`, `*.cer`, `*.jks`, `*.keystore`, `*.mobileprovision` |
| Generated artifacts | Android `.gradle/`, `.cxx/`, `app/build/` are ignored by the Expo template ignore rules; `*.apk`/`*.aab` and `dist/` are ignored at root |

No secret values were read or printed. Local `.env` files (gateway, auth, project,
file, ai, terminal, frontend, mobile) exist on disk and must stay local; Render
requires them as dashboard environment variables / secret files.

## 5. Deployment-Relevant Architecture

| Component | Entry point | Port | Requires |
|---|---|---|---|
| Gateway (only public entry) | `backend/gateway/src/index.js` | `PORT` (default 8000) | Redis; proxies to all services |
| Auth service | `backend/services/auth/src/index.js` | 8001 | MongoDB, Redis, Firebase service account |
| Project service | `backend/services/project/src/index.js` | 8002 | MongoDB, Redis, file service |
| File service | `backend/services/file/src/index.js` | 8003 | MongoDB, Redis |
| AI service | `backend/services/ai/src/index.js` | 8004 | MongoDB, Redis, OpenRouter key, file service |
| Terminal service | `backend/services/terminal/src/index.js` | 8005 | MongoDB, Redis, **Docker daemon** (spawns sandbox containers) |

- **Local orchestration:** `backend/start-all.mjs` + `serviceSupervisor.mjs` spawn all six
  processes and wait for `/ready` on each.
- **Health checks:** every service exposes `GET /health` and `GET /ready`
  (gateway: `GET /health` and `GET /ready` on port 8000).
- **Containers:** only `backend/services/terminal/Dockerfile` exists;
  `backend/docker-compose.yml` runs **Redis only** - there is no full-stack compose file
  and no Render config (`render.yaml` does not exist).
- **Database/queue:** MongoDB (all services except gateway), Redis (all services, incl.
  sessions in the gateway).
- **Frontend API URL:** `VITE_SERVER_URL` (default `http://localhost:8000`) in
  `frontend/src/utils/axios.js`, `hooks/useProjectEvents.js`, `components/editor/TerminalView.jsx`,
  `features/ai.js`.
- **Mobile API URL:** `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_TERMINAL_URL`
  (`mobile/src/constants/config.ts`).

## 6. Render Readiness

**Can the gateway run independently?** Yes - it is a plain Express server. Without
upstream services only `/health`, `/ready` and `/api/me` (Redis session) work;
`/api/*` proxies fail.

**Can the backend be consolidated into one free Render service?**
- Technically yes for gateway + auth + project + file + ai: they are plain Node
  processes, share the same `backend/shared` code via relative imports, and
  `start-all.mjs` already supervises them. A Render start command could run that
  supervisor (skipping the terminal image build).
- Practically constrained: Render's free instance is small (512 MB / 0.1 CPU), so six
  Node processes plus clients is heavy; free web services spin down after ~15 min
  idle, killing live sessions and WebSockets until a cold start (~1 min).
- **The terminal service cannot run on Render free**: it requires a Docker daemon to
  spawn per-session sandbox containers. It must be omitted or hosted elsewhere.

**Unsupported dependencies / required external services**
- MongoDB → use MongoDB Atlas free tier (external).
- Redis → Render Key Value is a paid resource; use a free external Redis
  (e.g., Upstash) for a zero-budget deployment.
- Docker for the terminal → not available on Render; terminal must be excluded.
- Firebase service account JSON (auth) → Render secret file.
- OpenRouter API key (AI).

**Background workers / persistent storage**
- No cron workers. Timers: terminal heartbeat/orphan sweeps and reservation timers
  (terminal only), AI SSE heartbeat (per request), Redis lock renewal. All are
  in-process and pause on spin-down.
- Application state lives in MongoDB/Redis, so no persistent disk is needed.

## 7. Required Environment Variables (names only)

- **Gateway:** `PORT`, `FRONTEND_URL`, `AUTH_SERVICE`, `PROJECT_SERVICE`,
  `FILE_SERVICE`, `AI_SERVICE`, `REDIS_URL`, `UPSTREAM_TIMEOUT_MS`, `NODE_ENV`,
  `LOGIN_RATE_LIMIT_MAX`, `WRITE_RATE_LIMIT_MAX`, `IMPORT_RATE_LIMIT_MAX`,
  `EXPORT_RATE_LIMIT_MAX`, `INTERNAL_SECRET`
- **Auth:** `PORT`, `MONGODB_URI`, `REDIS_URL`, `NODE_ENV`, `INTERNAL_SECRET`, `HOST`
  (+ Firebase service account file)
- **Project:** `PORT`, `MONGODB_URI`, `REDIS_URL`, `FILE_SERVICE`, `NODE_ENV`,
  `INTERNAL_SECRET`, `HOST`
- **File:** `PORT`, `MONGODB_URI`, `REDIS_URL`, `NODE_ENV`, `STORAGE_QUOTA_BYTES`,
  `QUOTA_LOCK_TTL_MS`, `QUOTA_LOCK_WAIT_MS`, `INTERNAL_SECRET`, `HOST`
- **AI:** `PORT`, `MONGODB_URI`, `REDIS_URL`, `NODE_ENV`, `OPENROUTER_API_KEY`,
  `AI_MODEL`, `FILE_SERVICE_URL`, `AI_REQUESTS_PER_HOUR`, `AI_DAILY_TOKEN_LIMIT`,
  `AI_DAILY_COST_LIMIT_USD`, `AI_INPUT_COST_PER_1K_USD`, `AI_OUTPUT_COST_PER_1K_USD`,
  `INTERNAL_SECRET`, `HOST`
- **Frontend (build time):** `VITE_SERVER_URL` plus the `VITE_FIREBASE_*` values
- **Mobile (build time):** `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_TERMINAL_URL`, `EXPO_PUBLIC_FIREBASE_API_KEY`,
  `EXPO_PUBLIC_GOOGLE_{WEB,ANDROID,IOS}_CLIENT_ID`

## 8. Recommended Zero-Budget Strategy

1. **Commit and push the current work first** (currently uncommitted - Render deploys
   from GitHub, so nothing recent would deploy).
2. **Frontend:** Render Static Site (free) serving `frontend/dist/`, with SPA rewrite to
   `index.html`; set `VITE_SERVER_URL` to the gateway's public URL at build time.
3. **Backend:** one free Render Web Service running gateway + auth + project + file + ai
   (supervisor entry, terminal excluded), with `NODE_ENV=production`, a single
   `INTERNAL_SECRET`, service URLs pointing at `127.0.0.1:<port>` inside the instance.
4. **Data:** MongoDB Atlas free tier; a free external Redis (Upstash-compatible).
   The gateway, auth, project, file and AI services must share the same Redis.
5. **Secrets:** Firebase service account as a Render secret file; OpenRouter key as an
   environment variable.
6. **Terminal:** excluded from Render; keep it local or host it where Docker is
   available (it is not a free-tier Render capability).
7. Accept free-tier spin-down (cold starts, dropped WebSockets) for a demo-grade
   deployment; upgrade to a paid instance for live terminal/streaming use.

## 9. Exact Next Steps

1. Review and commit the uncommitted work, then push `main` (requires user approval - not done in this audit).
2. Decide whether the web frontend is deployed from this repo (it is) and set the production gateway URL.
3. Provision MongoDB Atlas and an external Redis; collect their connection strings.
4. Create the Render static site and web service, add the env vars listed above.
5. Add a `render.yaml` blueprint (not present today) if infrastructure-as-code is wanted.
6. Deploy, then verify `/health` and `/ready`, sign-in, project CRUD, AI chat and file upload over HTTPS.

## Assessment

**Audit: PASS** - repository state, architecture and security posture are documented.

**Render deployment: BLOCKED** until (a) the current work is committed and pushed,
(b) MongoDB Atlas and external Redis are provisioned, (c) production env values and the
Firebase secret are configured, and (d) the terminal service's Docker requirement is
excluded from the Render deployment.
