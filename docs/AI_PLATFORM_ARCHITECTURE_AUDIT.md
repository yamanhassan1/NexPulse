# NexPulse AI Commercial Platform — Architecture Audit & Implementation Plan

**Phase:** PROMPT 01 — Audit and planning only
**Audit date:** 2026-12-15
**Code state:** working tree with extensive uncommitted changes; no commits were made for this audit
**Changes made in this phase:** none to application code, schemas, routes, infrastructure, or frontend design. This document is the only new file.

> This audit describes the repository as it exists in the working tree. It deliberately separates what is **implemented and tested**, what is **implemented but not verified**, and what **does not exist**. Nothing in this document should be read as approval to simulate payments, hardcode plans in the frontend, or trust client-side access decisions.

---

## Executive Verdict

NexPulse today is a working multi-service AI coding workspace (auth, projects, file tree, AI chat/proposals, Docker terminal) with **one AI provider path (OpenRouter)** and **no commercial layer**: no subscriptions, no plans, no wallet, no ledger, no payment integration, no admin roles, and no billing routes.

A billing core has been started as uncommitted WIP in `backend/services/ai/src/billing/` (`money.js`, `pricing.js`, `entitlements.js`, `defaults.js`) with 18 passing pure-function tests. It is **not wired to anything**: no models/collections, no reserve/settle/refund flow, no routes, no controllers, no webhook handler, no admin API, no frontend consumption. `models.js` referenced by the WIP does not exist.

The recommended implementation path is to keep billing inside the existing AI service (the service that already owns model calls and per-user metering), served through the existing gateway, using the existing `internalAuth` + `x-user-id` identity model. The gateway remains the only public entry point; the AI service remains the sole authority for plan, model access, and wallet debits.

**Blocking external dependencies before monetisation can be tested end-to-end:**

1. Payment provider is **not selected and no merchant account/credentials exist**. Provider choice depends on jurisdiction, payout currency, and tax handling. No payment-success path can be tested until this is resolved; nothing may be simulated.
2. Only `OPENROUTER_API_KEY` exists in configuration. Direct provider keys (OpenAI, Anthropic, Google, Mistral, xAI) are absent. The current AI service can only fulfil calls through OpenRouter; per-provider adapters are not implemented.
3. The OpenRouter model catalog is fetched live and cached in process memory (`llm.js`); it carries no cost or capability metadata. Model prices in `defaults.js` are seed estimates written against a `models.dev`-style schema and have **not** been verified against live provider pricing.

---

## Report A — Actual System Architecture and Data Flow

### A.1 Services and ports

| Component | Directory | Default port | Role | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| Gateway | `backend/gateway` | 8000 | Public REST + Socket.IO entry, CORS, CSRF, cookies/sessions, rate limits, proxy | `gateway/src/index.js` |
| Auth | `backend/services/auth` | 8001 | Firebase ID-token verification, user upsert, Redis session create/delete | `auth/src/controllers/auth.controller.js` |
| Project | `backend/services/project` | 8002 | Project CRUD, ownership-scoped | `project/src/models/project.model.js` |
| File | `backend/services/file` | 8003 | File tree/content, revisions, quotas, import/export locks | `file/src/controllers/file.controller.js` |
| AI | `backend/services/ai` | 8004 | Chat/SSE, conversations, proposals, tools, usage metering, billing WIP | `ai/src/index.js` |
| Terminal | `backend/services/terminal` | 8005 | Socket.IO PTY sessions in isolated Docker containers | `terminal/src/index.js`, `docs/engineering/TERMINAL_SECURITY_AND_RESOURCE_LIMITS.md` |
| Frontend | `frontend` | 5173 (Vite) | React/Redux editor, dashboard, AI sidebar, terminal, preview | `frontend/vite.config.js` |
| Mobile | `mobile` | Expo | React Native client using the same `/api/*` gateway | `mobile/src/services/aiService.ts` |
| Redis | docker-compose | 6379 (loopback) | Sessions, rate limits, quota locks, AI usage counters, terminal reservations | `backend/docker-compose.yml` |
| MongoDB | external URI | 27017 | Users, projects, files, conversations, proposals (not in compose) | per-service `.env.example` |

### A.2 Gateway routing (actual)

From `backend/gateway/src/index.js` lines 94–157:

- `POST /api/auth/login` → `loginLimiter` then proxied to auth. All `/api/auth/*` proxied with 16 kb JSON limit.
- `/api/project/*` → `protect` → `writeLimiter` → 64 kb JSON → project service.
- `/api/file/export`, `/api/file/import` → `protect` + dedicated limiters; `/api/file/*` → `protect` → `writeLimiter` → 25 mb JSON → file service (60 s proxy timeout).
- `/api/ai/*` → `protect` → 64 kb JSON → AI service (180 s timeout, `stream: true` for SSE pass-through).
- `/socket.io/*` and WebSocket upgrades → `protect` → terminal service (`protect` validates the session cookie from Redis).
- `GET /api/me` → `protect` → current session user from gateway controller.
- No `/api/billing`, `/api/plans`, `/api/wallet`, `/api/admin`, or webhook route is mounted.

Gateway middleware order: observability, request-id/security headers, CORS (configured origins + credentials), `cookieParser`, `morgan`, `csrfGuard`, then routes. There is **no global `express.json()`**; only auth/project/file/ai mounts parse JSON. CORS callbacks allow requests with no `Origin` header.

`csrfGuard` (`gateway/src/middleware/csrfGuard.js`) rejects unsafe cross-origin browser requests by comparing `Origin` against allowed origins, but **allows requests that omit `Origin`** (treated as non-browser clients such as server-to-server calls and health checks). This is standard for curl/service hops, but means a future payment-webhook route must authenticate by provider signature, never by cookie, and must not rely on CSRF for safety.

`protect` (`gateway/src/middleware/protect.js`) reads the `session` cookie, validates UUID format, reads `session-<uuid>` from Redis, checks the parsed record has a valid Mongoose ObjectId `_id`, and sets `req.user`. Redis errors fail closed with 503; malformed/missing sessions fail with 401.

`proxyWithHeader` (`gateway/src/utils/proxyWithHeaders.js`) builds **fresh** upstream headers: `content-type`, `cookie`, `x-request-id`, `x-user-id` (from `req.user._id`), and shared internal headers (`x-internal-secret` etc.). Browser-supplied `x-user-id` or internal headers are not forwarded. Streaming responses are piped with back-pressure; on client close the upstream fetch is aborted.

### A.3 Identity, sessions, and roles

- `User` schema (`auth/src/models/user.model.js`) contains only `firebaseUid`, `name`, `email`, `avatar` plus timestamps. `toJSON` strips `firebaseUid`.
- Login verifies a Firebase ID token via `firebase-admin`, upserts the user by `firebaseUid`, generates a random session UUID, stores the public user JSON in Redis under `session-<uuid>` with a 7-day TTL, and sets an `httpOnly` cookie (`secure` + `SameSite=None` in production, `SameSite=Lax` in dev). Logout deletes the Redis key and clears the cookie.
- **No roles, no admin flag, no permissions model, no admin UI exist anywhere in backend or frontend.** A future admin surface needs a new, explicit authorization mechanism; it must not be inferred from email or from "first user".
- Services trust the `x-user-id` header because only the gateway can reach them in production (`internalAuth` requires matching `INTERNAL_SECRET`, minimum 64 chars in production, fail-closed). In development without `INTERNAL_SECRET`, `internalAuth` permits the documented open mode. `.env.example` files default `HOST=127.0.0.1`.
- Internal service routes, including AI, can only be reached by the gateway, which itself requires a valid Redis session for everything under `/api/ai`.

### A.4 AI request lifecycle (actual, as implemented)

Entry: `POST /api/ai/chat` (`ai.route.js:26`), middleware `aiChatLimiter`, controller `chat` in `controllers/ai.controller.js`.

1. **Input validation (`ai.controller.js:71–183`):** requires `x-user-id` as valid ObjectId; validates `projectId`; `mode` in `ask|build|agent`; non-empty message ≤ 4000 chars; validates `conversationId`; derives/validates `turnId` UUID; validates `model` format via `resolveAiModel`; sanitizes `editorContext`. If `editorContext` has a file and `bufferStatus === "saved"` and content is not excluded and < 20 000 chars, it fetches the authoritative file from the file service and compares `sourceRevision`, returning `409` with conflict details on mismatch (or `409`/`503` for missing/unverifiable file).
2. **Model validation (`ai.controller.js:176–183, 219–224`):** calls `listAiModels()` (OpenRouter catalog, 10-minute in-memory cache, `utils/llm.js`). If the catalog is non-empty and the requested model is not in it, returns `400`. If the catalog is empty (no API key / provider failure returns error from controller path?), the model string passes format validation only.
3. **Conversation/turn persistence (`ai.controller.js:194–273`):** finds or creates `AiConversation` (`owner`, `projectId`, title, mode, model, up to 100 messages). Turn idempotency: if a user message with the same `turnId` exists, a differing content/mode/requestHash is rejected `409`; the user message is appended once. If an assistant message already exists for that `turnId`, the cached reply and associated proposals are replayed over SSE with `replayed: true` and **no provider call and no usage recording**.
4. **SSE start (`ai.controller.js:275–308`):** sets `text/event-stream`, flushes headers, sends `start` event with `requestId`, `taskId`, `conversationId`, `turnId`; installs client-close abort and 15 s keepalive heartbeats.
5. **Graph execution (`ai.controller.js:362–382`):** builds recent history (last 6 messages), invokes `graph({ projectId, userId, conversationId, turnId, requestId, editorContext, mode, model })` from `graph/graph.js`, streams with LangGraph `streamMode: "updates"`, recursion limit `min(40, maxToolCalls * 2 + 2)`, tool-call caps per mode `ask: 8, build: 12, agent: 20` (`ai.controller.js:17`).
6. **Streaming loop (`ai.controller.js:391–529`):**
   - On each `chunk.agent`, reads `lastMessage.usage_metadata` (`input_tokens`, `output_tokens`). If absent, **estimates** tokens: `ceil((4000 + message.length + historyChars + editorContextChars + toolCallCount * 8000) / 4)` input and 4096 output, setting `usageEstimated = true`.
   - Adds to `tokenUsage` and calls `recordAiUsage(userId, { inputTokens, outputTokens })` (Redis daily counters).
   - If `isAiBudgetExceeded(dailyUsage)`, throws `"AI daily usage budget reached; the request was stopped."`
   - On `tool_calls`, enforces `maxToolCalls` and emits `tool_start`.
   - On text content, captures `finalMessage`; emits `message` immediately for `ask` mode or once a proposal exists / no change request detected; otherwise defers until end to re-emit a corrected message if a build/agent change request produced no proposal.
   - On `chunk.tools`, emits `proposal_created` for `result.operation === "proposal_created"`, `tool_result` for success, `tool_error` otherwise.
7. **Completion (`ai.controller.js:531–581`):** appends assistant message (≤ 20 000 chars) to conversation; emits `usage` event `{ inputTokens, outputTokens, costUsd: calculateAiCost(tokenUsage), estimated, requestId, taskId }`; emits `done`; ends response. On error after headers are sent, emits SSE `error`; otherwise returns HTTP 500 JSON. On client disconnect, marks `outcome = "cancelled"` and aborts the graph via `AbortController`.
8. **Finally (`ai.controller.js:607–622`):** clears heartbeat and logs one structured JSON line (`ai_task`) with request id, mode, duration, tool call count, tokens, estimated flag, outcome. **No persistent per-request usage record is written** — only aggregated Redis daily counters plus this log line.

### A.5 Provider client and model catalog

`ai/src/utils/llm.js`:

- Exports `AI_MODEL` (env `AI_MODEL`, default `deepseek/deepseek-chat`), `createLlm(model)`, `listAiModels()`, `resolveAiModel(modelId)`.
- `createLlm` requires `OPENROUTER_API_KEY`; constructs `ChatOpenRouter` from `@langchain/openrouter` with `temperature: 0`, `maxTokens: 4096`, `maxRetries: 0`. **OpenRouter is the only provider integration.** No OpenAI/Anthropic/Google/Mistral/xAI/Groq/Ollama SDKs or adapters are installed or configured.
- `listAiModels` caches the mapped OpenRouter `/api/v1/models` response for 10 minutes in module memory (`id`, `name`, `provider` = author, `contextLength`). It returns `{ models: [] }` if the API key is missing. On HTTP error it throws (surfaced by `GET /api/ai/models` as an error by `models.controller.js`).
- `resolveAiModel` validates `^[a-z0-9][a-z0-9._:/-]*$`, ≤ 200 chars, falls back to `AI_MODEL` when empty.

### A.6 AI graph, tools, and file-editing flow

- `graph/graph.js` builds the LangGraph agent; `graph/tools.js` exposes mode-scoped tools: read-only project tools in `ask`, proposal-creating tools in `build`/`agent` (tests assert no direct write tools in build/agent). Tools call the file service through `utils/fetchFileAPIs.js` with internal credentials and `x-user-id`.
- File edits are **proposals** (`models/aiProposal.model.js`): up to 20 changes per proposal, per-change base revision, statuses `pending → applying → applied` (or `rejected`, `failed`, `conflict`, `rolling_back`, `rollback_failed`, `rolled_back`), TTL index on `expiresAt`, unique partial index on `(owner, projectId, conversationId, turnId)` for non-empty turn ids. `proposal.controller.js` handles approve/reject/rollback with revision checks before calling file-service writes. Approval, rejection, and rollback are **not metered** and have no plan gating.
- File service (`file/src/controllers/file.controller.js`) enforces ownership, names (≤ 255), tree depth (100), max file bytes (6 MB default via `MAX_FILE_BYTES`), max project bytes (32 MB via `MAX_PROJECT_BYTES`), max project files (2000 via `MAX_PROJECT_FILES`), quotas via Redis lock (`lock:quota:<userId>`, `QUOTA_LOCK_TTL_MS`, `QUOTA_LOCK_WAIT_MS`), content revisions (`sourceRevision` and workspace revision hashes), and workspace sync for terminal changes.
- Terminal service runs each session in a Docker container with read-only root, `--cap-drop=ALL`, `no-new-privileges`, non-root uid 10001, memory/CPU/PID limits, per-user and host-wide Redis reservations, creation/idle/duration limits (`NEXPULSE_TERMINAL_*` env vars). Session/container limits are global env constants, **not tied to plans or credits**.

### A.7 Current AI usage controls (the only "billing-like" logic that exists)

- `middleware/aiChatLimiter.js`: Redis fixed-window hourly request cap per hashed user id (`AI_REQUESTS_PER_HOUR`, default 60) using Lua `INCR`+`PEXPIRE`; before proceeding it reads daily usage via `getDailyAiUsage` and rejects with 429 if over budget, with `Retry-After` until UTC midnight; Redis unavailability returns 503; malformed `x-user-id` falls through to controller validation (401).
- `utils/aiUsage.js`: Redis keys `ai:usage:<UTC-day>:<sha256(userId)>:tokens` and `:cost`; TTL refreshed to next UTC midnight on each record. Daily budget: `AI_DAILY_TOKEN_LIMIT` default 250 000 tokens and `AI_DAILY_COST_LIMIT_USD` default $1. Cost is computed with **flat env pricing** `AI_INPUT_COST_PER_1K_USD` (default 0.00014) and `AI_OUTPUT_COST_PER_1K_USD` (default 0.00028), stored as decimal via Redis `HINCRBYFLOAT`/`INCRBYFLOAT` (Lua). This is shared across all models regardless of provider or tier and does not account for cached or reasoning tokens.
- Budget is enforced **before** a request (limiter) and **inside** the graph loop after each model step is recorded. Because the check happens after calling the provider and recording the step, an in-flight request can overshoot the daily budget by one model step, and there is no per-request reservation or concurrency control beyond the hourly count.
- No plan tiers, model restrictions, credit balances, or wallet exist in any live path.

### A.8 Frontend

- API client: `frontend/src/utils/axios.js` (base `VITE_SERVER_URL`, `withCredentials`) and `features/ai.js` for SSE streaming via fetch/XHR; session bootstrap in `features/session.js` calls `/api/me`.
- AI sidebar: `components/editor/AiChatSidebar.jsx` + modular pieces in `components/editor/ai/*`. It loads models from `GET /api/ai/models` (`AiChatSidebar.jsx:146`), passes selected model id into chat requests, and renders `AiModelSelector.jsx` (lists every model returned by the service, plus "Default model"; no price, tier, lock, or credit display).
- Usage returned in the SSE `usage` event is not rendered; no credit counter, wallet, plan badge, billing page, pricing page, or admin page exists.
- The only monetisation UI strings in the repo are `Sidebar.jsx` lines 8–9/46–57/94–105: an "Upgrade Plan / Upgrade to Pro for more credits / Upgrade Now" button whose handler shows a toast `"Upgrade plans are coming soon."` (two responsive copies of the same panel).
- Theme registry `themes/themes.js` includes `deep-ocean` and `cursor-dark`; one pre-existing unit test fails (`deep-ocean: secondary text 2.80:1 on surface`) and is unrelated to billing.
- Mobile client `mobile/src/services/aiService.ts` calls `/api/ai/*` through the gateway with cookie session; note its SSE parser listens for `status`/`delta`/`proposal` events while the server emits `start`/`message`/`tool_result`/`proposal_created`/`usage`/`done` — an existing compatibility gap that is outside billing scope but should be tracked before depending on mobile usage/error events.

### A.9 Baseline verification status

| Check | Result | Notes |
| :--- | :--- | :--- |
| AI billing core tests (`node --test test/billingCore.test.js`) | **18/18 pass** | Pure-function tests only; no DB/HTTP/Redis/integration coverage |
| Other AI service tests | Present (`chatModel`, `conversationController`, `editorContext`, `fileDiff`, `fileTools`, `models`, `proposalController`) | Not re-run in this audit except billing core; no billing hooks into them yet |
| Frontend unit tests | 160/161 pass | Pre-existing `deep-ocean` contrast failure; no billing frontend tests |
| Frontend ESLint/build | Previously verified clean/passing in working tree | No billing UI exists yet to break them |
| Billing routes/controllers/models | **Absent** | Verified by repo-wide search: only `src/billing/{money,pricing,entitlements,defaults}.js` and `test/billingCore.test.js` mention billing/subscription/wallet/credits |

---

## Report B — Billing, Subscription, and Payment Gap Analysis

### B.1 What exists today

**Live system:** no plans, no subscriptions, no trials, no entitlements, no wallet, no ledger, no payment provider, no invoices, no admin controls, no billing UI, no gateway billing routes. The only live controls are the Redis hourly request limiter and daily token/$ budget described in A.7, applying identically to every authenticated user.

**Uncommitted WIP (not wired, not complete): `backend/services/ai/src/billing/`**

| File | What it implements | What it does not do |
| :--- | :--- | :--- |
| `money.js` | Integer micro-USD constants (1 USD = 1 000 000 micro-USD; 1 NAC = 1 000 micro-USD = $0.001), safe-integer assertion, USD↔micro conversion, credits↔micro (ceil default, floor option), formatting | Only non-negative integers supported; no signed ledger entry type, no currency other than USD, no rounding policy per provider invoice |
| `pricing.js` | `DEFAULT_PRICING_CONFIG` (targetMargin 0.55, minimumMargin 0.40, paymentFeeRate 2.9%, fixed 300 000 micro-USD, infrastructure 200 micro-USD/request, minimum 1 credit), `providerCostMicro` (input/cached/output + reasoning as output, cached not double-counted), `priceRequest` (retail = cost / (1 − margin), margin clamped to [minimum, 0.95], credits rounded up, min 1 credit if cost > 0, effective margin reporting, `pricesVersion`), `estimateMaxCostMicro`, `estimateCreditsFor`, `grossMargin` | Comment says values are read from an `AiPricingConfig` collection with admin overrides — **no such model/collection/API exists**. No versioned price history storage. No provider-fee/rounding handling beyond estimates. `providerCostMicro` uses JS floats internally before rounding to integer micro-USD |
| `entitlements.js` | Subscription statuses `trialing/active/past_due/canceled/expired`; `isSubscriptionEntitled` (trialing/active/past_due, period end and trial end checks); `resolvePlan` fallback to `free`; `canUseModel` (active status, freeEligible for free plan, tier ≤ `plan.maxModelTier`, `allowPurchasedUnlock` param); `canUseMode` (`ask` default on unless `modes.ask === false`, `build`/`agent` boolean); wallet buckets `["free","included","promo","purchased"]`; `totalBalance`, `availableBalance` (total − reserved), `allocateFromBuckets` (ordered allocation, returns allocations/covered/shortfall) | No persistence, no reservation/settlement/refund, no bucket expiry or monthly reset, no definition of what happens to unused included/free credits, no handling of `past_due` grace policy beyond "still entitled until period end", no trial-once or anti-abuse record, no way to purchase/earn credits, no role check, no idempotency |
| `defaults.js` | Seed arrays: 4 plans (`free` 100 credits/40 req/day/tier 0/agent off; `starter` $9.99, 4 000 credits, tier 1, 200 req/day, 8 agent tool calls; `pro` $19.99, 10 000 credits, tier 2, 600 req/day, 12 tool calls; `ultra` $39.99, 20 000 credits, tier 3, 2 000 req/day, 20 tool calls); `TRIAL_DEFAULTS` (7 days, 500 credits, tier 2, all modes); 5 credit packs ($4.99→4 990 NAC, $9.99→9 990, $19.99→19 990, $49.99→49 990, $99.99→99 990 — i.e. 1 000 NAC per $1 before any bonus); 11 model catalog seed entries across deepseek/openai/google/mistralai/anthropic/xai/ollama with micro-USD per 1M-token prices, `freeEligible`, `maxModelTier` mapping, capabilities, `requiresEnv` for ollama; `DEFAULT_MODEL = "deepseek/deepseek-chat"` | All comments say values are copied to MongoDB on first boot and the catalog is replaced by an OpenRouter sync when credentials exist — **none of that exists**: no `models.js`, no seeding, no sync, no collection names, no `AiPricingConfig`, no migrations. Plan `trialDays` is 0 for every plan even though `TRIAL_DEFAULTS` describes a separate 7-day trial; the relationship is undefined. Model IDs/prices are seeds, not verified against current provider catalogs. `ollama/llama3.2` is listed but no Ollama integration exists |

**Test coverage of WIP:** `test/billingCore.test.js` has 18 passing tests covering money conversions, cost calculation (input/cached/output/reasoning), margin pricing, minimum margin clamp, minimum 1-credit rule, zero-cost request, max-output estimate, gross margin, bucket ordering, shortfall reporting, reserved balance, free-model eligibility, paid tier access, disabled models, mode permissions, and expired-subscription fallback. It has **no** tests for persistence, concurrency, idempotency, HTTP routes, auth/admin, webhooks, reserve/settle/refund, trial abuse, or frontend.

### B.2 Missing components (complete gap list)

1. **Persistence models/collections:** plan catalog, pricing config (versioned), model catalog, subscriptions, trials, wallets (per-user, per-bucket balances + reserved), immutable ledger entries, payment/checkout orders, credit packs, webhook events (idempotency), usage events (per-request cost/settlement records), admin audit log. None exist.
2. **Bootstrap/seeding:** copying defaults into MongoDB idempotently on boot or via migration, with schema validation and versioning. None exists.
3. **Entitlement enforcement in live AI path:** `chat` does not resolve a plan, check mode access, check model access, check request quota, reserve credits, or block when balance is insufficient. `listModels` does not filter by plan or attach pricing/availability. Proposal approve/rollback is ungated. Terminal session limits and project/file quota limits are not plan-aware.
4. **Wallet and ledger mechanics:** reserve before provider call, settle actual usage, refund difference, release on failure/cancel/disconnect, reject on insufficient available balance including concurrent in-flight requests, enforce non-negative balances atomically (Mongo transaction or conditional update), record immutable double-entry or signed ledger entries, bucket draw order, monthly allowance reset, credit expiry policy for promotional/free/included buckets vs purchased credits.
5. **Provider registry and model pricing:** multi-provider client factory (OpenAI, Anthropic, Google, Mistral, xAI, OpenRouter, local Ollama, optional embeddings), provider key configuration, model catalog sync with cost/capability/cached/reasoning pricing, per-model max output, admin override, fallback behavior. Only OpenRouter exists.
6. **Payment integration:** provider adapter (checkout session/order creation, redirect/return URLs, subscription creation/update/cancel, one-time credit pack purchase, customer portal), raw-body webhook endpoint with signature verification, event idempotency store, mapping external prices to internal plan/pack IDs, currency/tax/invoice handling. Provider unselected; nothing implemented.
7. **Billing APIs via gateway:** public/user endpoints (plans/packs catalog, current subscription, wallet summary, ledger/pagination, usage history, checkout initiation, cancel/resume, portal) and admin endpoints (roles required, pricing config, plan/pack editing, model catalog override, grant/adjust credits, user lookup, profitability/margin dashboard, webhook event log). No routes/controllers exist; no gateway `/api/billing` mount.
8. **Frontend/mobile surfaces:** pricing page, plan selector, credit packs, wallet/usage dashboard, billing history, checkout redirect states, entitlement-aware model picker (locks, upgrade prompts), quota-exhausted UX, admin dashboard. Only a placeholder toast exists.
9. **Admin identity/authorization:** no roles in `User`; no admin bootstrap mechanism; no audit trail.
10. **Observability/financial controls:** per-request cost reconciliation against provider invoices, margin monitoring, alerting on low margin or webhook failures, dead-letter/replay for webhooks, daily aggregation, audit log. None exist.

---

## Report C — Security, Access Control, Secrets, and Compliance Findings

### C.1 Credentials and secrets

- **Firebase service-account key file is present on disk at `backend/services/auth/serviceAccountKey.json` and is loaded directly.** It is covered by `.gitignore` (`serviceAccountKey*.json`) and `git ls-files` confirms it is **not tracked** in git. It must still be rotated if ever committed/shared, excluded from container images and backups where possible, and replaced with a secret manager/injected credential in production. Contents were not read for this audit.
- `.env.example` files are tracked and contain only empty placeholders, localhost URLs, tunables, and public Firebase web client identifiers (`VITE_FIREBASE_*` are public by design). Frontend `VITE_*` variables are compiled into the bundle and must never hold provider or payment secrets.
- Internal service authentication uses `INTERNAL_SECRET`; production asserts a minimum 64-character secret and fails closed. `.env.example` files ship it blank and default `HOST=127.0.0.1`. Any production deployment that binds `0.0.0.0` (container networking) must enforce private network isolation and set `INTERNAL_SECRET`; otherwise any host that can reach the container can impersonate the gateway with arbitrary `x-user-id`.
- No payment provider keys, webhook signing secrets, or price IDs exist in any `.env.example`. They must be added as backend-only env vars once the provider is chosen.

### C.2 Trust boundaries and access control

- Public entry is the gateway; internal services rely on `x-user-id` from the gateway. `proxyWithHeader` constructs fresh headers, so client-supplied identity headers are dropped. This is sound provided internal services remain unreachable from untrusted networks.
- **No admin role exists.** Any admin billing endpoint added without a new, independently verified admin role/allowlist would be exploitable by every signed-in user. Admin checks must be enforced server-side in the owning service (not only hidden in UI), and all admin mutations should emit audit records.
- `protect` sessions are stored server-side in Redis; logout invalidates them. However, role/plan changes stored in the session object would not propagate until logout because the session stores the public user record (`_id`, `name`, `email`, `avatar`). Plan/wallet data must therefore be read from authoritative storage on each request (not cached in the session cookie/record), or session invalidation must be implemented.
- Gateway `csrfGuard` permits missing `Origin`; cookie-authenticated state-changing endpoints still rely on the cookie being `SameSite=None` in production. Billing mutations (checkout start, cancel, admin edits) should additionally enforce origin/CSRF and idempotency; webhook routes must bypass cookie auth and verify signatures over raw bodies.
- `POST /api/ai/chat` is guarded by a Redis hourly limit only at the AI service; there is no gateway-level rate limit on `/api/ai`, and `proposal approve/reject/rollback` and conversation routes have no dedicated rate limits. Billing must not rely on the existing hourly limiter to prevent credit-draining retries (e.g., replayed `turnId` is free by design, but new turns and concurrent streams are not serialized per user).
- `isSubscriptionEntitled` treats `past_due` as entitled until `currentPeriodEnd`. That is a product policy choice with revenue risk that must be explicitly confirmed; webhook-driven dunning/grace behavior must set `currentPeriodEnd` and status deterministically.

### C.3 AI-specific and financial security risks

1. **Budget enforcement timing:** the daily budget is pre-checked in the limiter, but actual enforcement in the stream loop occurs after each provider step is recorded. A single request can exceed remaining daily budget by up to one model step (and if token usage is estimated, the recorded amount may differ from actual provider invoices). Future credit reservation must happen before the provider call.
2. **Concurrent requests vs balance:** no per-user concurrency limit is enforced in the AI service even though `defaults.js` plans define `limits.concurrency` and there is no lock or atomic balance decrement. Two simultaneous chats could both pass an available-balance check and overdraw. Atomic reservation (conditional updates/transactions) and/or per-user concurrency gates are required.
3. **Usage estimates and non-reporting:** when `usage_metadata` is missing, tokens are estimated and flagged `usageEstimated` only in logs/SSE; there is no per-request record linking actual provider cost to a debit. Downstream billing must store estimated vs reported usage and define settlement policy (e.g., settle reported, reserve against worst case).
4. **Floating-point money in live Redis counters:** `aiUsage.js` stores costs as Redis float increments (`INCRBYFLOAT`/`.toFixed(8)`) and computes USD from flat env rates. This contradicts the integer-micro-USD invariant for billing and must not be used for credit debits. Existing counters can remain for legacy throttling only if explicitly migrated or retired per plan.
5. **Model catalog exposure:** `GET /api/ai/models` returns every OpenRouter model to any authenticated user, with no plan filtering or pricing. `chat` accepts any model in that catalog regardless of plan. Entitlements currently exist only as pure functions and are not consulted.
6. **Cached turn replay vs billing:** a repeated `turnId` returns the stored assistant reply with no provider call and no usage recording. Billing must ensure replays are free and that only a real provider dispatch can reserve/settle credits, while protecting against turn-id collisions and race conditions between two identical concurrent requests (current code can append one user message but both could proceed to stream).
7. **Disconnect/cancel/timeout settlement:** AI SSE closes on client disconnect and aborts the graph, and gateway aborts upstream on close; provider calls already made still incur cost. Billing must settle consumed cost (and refund the unused reservation) in a `finally`-style path even on cancellation/error, with idempotent release keys.
8. **Proposal actions and terminal are unmetered:** file edits applied through proposals and terminal container sessions consume infrastructure without any plan/credit accounting. Whether these are included in plans or metered separately is a product decision that must be settled before finalising plan limits.
9. **Webhook surface risks:** webhook endpoints must be mounted so the raw body reaches signature verification (the gateway has no global JSON parser, but the AI service has a global `express.json({ limit: "512kb" })` in `ai/src/index.js`, which would consume the raw body before a route handler unless raw handling is designed in). Webhooks must be idempotent (unique event id persisted before side effects; replay-safe), verify signatures with constant-time comparison, reject unsigned/unknown events, and never trust amounts/plan slugs from the client.
10. **Secret handling in logs:** AI error logging prints the full error object (`console.error(\`AI STREAM ERROR ... ${error}\`)`); provider errors could echo request fragments. Billing code must avoid logging keys, webhook signatures, or full payment payloads.
11. **Mobile SSE/auth:** mobile sends the session id in a manual `Cookie` header over XHR (works only if the platform permits it) and parses different SSE event names than the server emits (`status/delta/proposal` vs `start/message/tool_result/proposal_created/usage/done`). Entitlement errors and usage events will not surface correctly on mobile until that client is aligned (not fixed in this audit).
12. **Secret-bearing client build:** only Firebase web identifiers are in frontend env; confirm no `VITE_` payment secret is ever introduced.

---

## Report D — Data Model, Persistence, and Migration Impact

### D.1 Existing collections/models (actual)

| Model | Collection (inferred from Mongoose model name) | Key fields/indexes | Billing relevance |
| :--- | :--- | :--- | :--- |
| `User` (`auth`) | `users` | `firebaseUid` (unique), `name`, `email` (unique, lowercase), `avatar`, timestamps; `toJSON` strips `firebaseUid` | No role/plan fields; future admin role needs schema addition or separate collection. Auth and AI services connect to the same MongoDB URI/DB name (`nexpulse`) by default. |
| `Project` (`project`) | `projects` | `owner`, `name` (≤120), `description` (≤2000), `starred`, `lastOpenedAt`, timestamps; index `(owner, updatedAt)`, `(owner, starred, updatedAt)` | Quota/plan limits not enforced; ownership used by AI/file/tools via `x-user-id`. |
| File (`file`) | per existing file controller | tree nodes with owner/project/parent/type/content/encoding/revision fields, soft delete, quota locks | Storage quotas are env-based (`STORAGE_QUOTA_BYTES`, default 0 = unlimited); no plan mapping. |
| `AiConversation` (`ai`) | `aiconversations` | `owner`, `projectId`, `title`, `mode`, `model` (required string), `messages[]` (role, content ≤ 20 000, mode, turnId, requestHash, model, timestamps), max 100 messages; index `(owner, projectId, updatedAt)` | Model id is stored per conversation/message; no cost/credit/turn billing record; cached replay keyed by `turnId`. |
| `AiProposal` (`ai`) | `aiproposals` | `owner`, `projectId`, `conversationId`, `turnId`, `summary`, editor context fields, `changes[]` (≤20), status enum, `appliedChanges[]`, `failureMessage`, `expiresAt` (TTL index), unique partial `(owner, projectId, conversationId, turnId)` | File mutations are proposal-gated; no billing correlation id. |
| Redis keys | shared Redis | `session-<uuid>` (7 d), rate-limit keys (`ratelimit:*`, `ai:requests:<hash>` 1 h), `ai:usage:<day>:<hash>:tokens|cost` (until UTC midnight), `lock:quota:<userId>`, terminal reservation keys | Only existing usage "store" is ephemeral Redis counters; lost on TTL/eviction, not auditable. |

### D.2 Required new persistence (design requirements, not yet created)

All new billing collections should live in the same MongoDB database used by the AI service and use Mongoose models under `ai/src/billing/` (completing the started pattern; `models.js` is missing). Minimum entities:

- **Plan** — admin-editable: `slug` (unique, immutable once published ideally), `name`, `description`, price in micro-USD monthly/annual, `includedCredits`, `maxModelTier`, `modes`, `limits` (daily requests, agent tool calls, concurrency, terminal sessions, storage if tied), `active`, `sortOrder`, version/timestamps. Frontend must fetch this; never hardcode.
- **TrialPolicy** or fields on plans — eligibility (first subscription only), duration, credits, tier/modes; prevent repeat trials per user / payment customer.
- **CreditPack** — `slug`, `name`, `priceMicro`, `credits`, bonus, active, sortOrder, provider price id (once provider selected).
- **ModelCatalog** — `provider`, `modelId` (unique), `displayName`, `tier`, `freeEligible`, `contextWindow`, `maxOutputTokens`, `capabilities`, `prices` (input/output/cached per 1M tokens micro-USD), `pricesVersion`/`source` (seed|sync|admin), `status` (active/hidden/disabled), `requiresEnv`/provider key availability, timestamps.
- **PricingConfig** — singleton/versioned: `targetMargin`, `minimumMargin`, `paymentFeeRate`, `paymentFeeFixedMicro`, `infrastructureMicroPerRequest`, `minimumCreditsPerRequest`, effective date/version, updatedBy. Must be read at request time by AI service; price changes must not retroactively alter settled ledger entries.
- **Subscription** — `userId` (unique active), `planSlug`, `status` (enum matching `entitlements.js`), `provider`, `providerSubscriptionId`, `currentPeriodStart/End`, `trialEndsAt`, `cancelAtPeriodEnd`, `graceEndsAt`, idempotency/version, timestamps; index for webhook lookups by provider ids. Only webhooks/server-side billing may mutate status.
- **Wallet** — `userId` unique, bucket balances in integer micro-USD or NAC (choose one canonical unit; WIP uses micro-USD internally and NAC only for display/pricing fields), bucket expiries, `reserved` total or per-reservation references, `version` for optimistic concurrency; **must never go negative**. Available = sum(buckets) − outstanding reservations.
- **WalletLedgerEntry (immutable)** — append-only: `userId`, `type` (grant, purchase, reserve, settle, refund, release, expire, adjustment, chargeback), `bucket`, `amountMicro` (or credits with integer micro), `direction`/sign, `balanceAfter` per bucket, `reservationId`, `requestId`, `paymentId`/`webhookEventId`, `idempotencyKey` (unique), `metadata` (model, tokens, pricesVersion, margin), `createdAt`, `createdBy` (system/admin id), reason. No updates/deletes; corrections via compensating entries. Unique index on `idempotencyKey` prevents double debit/credit.
- **Reservation** — `reservationId` (unique), `userId`, `requestId`/`turnId`, `amount`, `allocations` by bucket, `status` (held/settled/released/expired), `expiresAt`, `settledAmount`, timestamps. Needed for reserve → settle/refund flow and crash recovery sweeper.
- **UsageRecord** — per provider call or per chat request: `requestId`, `userId`, `conversationId`, `mode`, `model`, `provider`, token usage (input/output/cached/reasoning), `estimated` flag, `providerCostMicro`, `retailMicro`, `credits`, `marginApplied`, `effectiveMargin`, `pricesVersion`, `outcome`, duration, timestamps. Serves profitability reporting and reconciliation; log-only `ai_task` currently is insufficient.
- **Payment / Order** — `userId`, `provider`, `providerCheckoutId`, `kind` (subscription|credit_pack), target slug/pack, amountMicro, currency, status (pending/paid/failed/refunded/chargeback), provider references, idempotency key, timestamps.
- **WebhookEvent** — `provider`, `eventId` (unique compound), `type`, received/processed timestamps, payload hash or sanitized payload, processing status/attempts/error; side effects only after durable insert or within the same transaction.
- **AdminAuditLog** — `actorUserId`, `action`, `targetType`, `targetId`, `before/after` (sanitized), timestamp, request id.
- **User role** — extend `User` with minimal `role: "user" | "admin"` (default `"user"`, never client-assignable) or separate `AdminUser` allowlist; admin gate checks DB per request. No role exists today.

### D.3 Data integrity and concurrency requirements

- All money/credit arithmetic must use integer micro-USD (or integer NAC) only; no `INCRBYFLOAT`, no floating point balances. `pricing.js` should round provider cost to integer micro-USD at defined boundaries and store token prices as integers.
- Reserve/settle/refund must be atomic per wallet. Use MongoDB multi-document transactions where the deployment runs a replica set, or a single-document conditional `findOneAndUpdate` on the wallet with `version` + ledger insert compensated on failure; document the choice and test concurrent debits so balance never goes negative. The existing dev setup points at a standalone URI default; whether transactions are available must be verified per environment before relying on them.
- Idempotency keys are required for: chat turn settlement (tie to `turnId`/requestId so a retry/replay cannot double-charge), webhook events (provider event id), credit pack purchases, plan changes, admin adjustments, and refunds on cancel/disconnect/error.
- Pricing snapshot: reservation and settlement records must store the price config/model price version used, so later catalog edits or syncs do not rewrite history.
- Migration/bootstrap: seed defaults idempotently (`upsert` by slug, never overwrite admin-edited documents on restart unless a migration version applies). Model catalog sync must not clobber admin overrides; mark source and manual lock flags.
- Redis daily counters: either migrate legacy `ai:usage` limits to plan-based entitlements or keep a clearly scoped legacy throttle that does not interfere with wallet debits. Plan rollout must decide retirement timing; do not have two competing budget systems silently enforcing different limits.
- Indexes: unique indexes on user wallet, active subscription per user, ledger idempotency key, model `provider+modelId`, webhook `provider+eventId`, payment provider ids; TTL/cleanup only for non-financial ephemeral data. Ledger and usage records should be retained per accounting policy (never TTL-deleted casually).

---

## Report E — Commercial Feasibility, Pricing, and Profitability Risks

### E.1 Unit economics as designed in WIP

- Retail price formula: `retailMicro = ceil(providerCostMicro / (1 − margin))`, with target margin 55% and enforced floor 40% (clamped ≤ 95%). Example from tests: $1.00 provider cost at 55% → about $2.23 retail; margin floor always enforced server-side. Credits: 1 NAC = $0.001 retail, rounded **up** to whole credits, minimum 1 credit on any cost-bearing request. This integer credit round-up adds small extra margin per request (and makes tiny requests relatively more expensive, which is favourable to margin).
- Plan seeds (subject to change; must be admin-editable, not hardcoded in frontend):

| Plan | Monthly price | Included credits | Model tier | Daily requests | Agent tool calls | Modes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Free | $0 | 100 NAC ($0.10 retail) | 0 (free-eligible only) | 40 | 0 (agent off) | ask, build |
| Starter | $9.99 | 4 000 NAC ($4.00 retail) | 1 | 200 | 8 | ask, build, agent |
| Pro | $19.99 | 10 000 NAC ($10.00 retail) | 2 | 600 | 12 | ask, build, agent |
| Ultra | $39.99 | 20 000 NAC ($20.00 retail) | 3 | 2 000 | 20 | ask, build, agent |
| Trial (separate defaults) | — | 500 NAC ($0.50 retail) | 2 | — | — | 7 days, all modes |

- Credit packs: Mini $4.99 → 4 990 NAC, Developer $9.99 → 9 990, Pro $19.99 → 19 990, Power $49.99 → 49 990, Studio $99.99 → 99 990. All are **exactly 1 000 NAC per $1**, i.e. 0% pack bonus, equal to the base NAC price.

### E.2 Risk analysis of the defaults

- **Included credits vs subscription price at 55% target margin:** at a 55% gross margin, $1 of retail credits costs $0.45 in provider spend. Starter's 4 000 NAC ($4 retail) consumes roughly $1.80 expected provider cost against $9.99 gross revenue (≈82% margin before fees, ≈79% after 2.9% + $0.30 ≈ $0.59 fee), leaving room for payment fees and infrastructure within the 55% floor. Pro ($10 credits → ≈$4.50 cost on $19.99, ≈77% margin before fees) and Ultra ($20 credits → ≈$9 cost on $39.99, ≈77%) are similarly above the 55% target on expected usage. **However**, margin is only assured if credits actually price at retail and provider cost estimates match invoices; the formula passes provider cost directly into retail, so the stated margin holds per-credit only if model price data is accurate and usage is metered truthfully.
- **Biggest margin risks:** (1) seed model prices in `defaults.js` are unverified estimates and stale models (e.g., `mistral-large`, `claude-3.5-sonnet`, `gpt-4o`, `grok-2`, `claude-3-opus`, `gemini-2.5-pro-preview`) may not match current provider/OpenRouter listing or may be deprecated — a live sync and admin review are mandatory before charging real money; (2) token estimation fallback (chars/4, fixed 4096 output) can under- or over-charge if provider usage metadata is missing — underbilling erodes margin, so billing should reserve worst-case and settle only on reported usage where available, with explicit policy for missing usage; (3) cached/reasoning tokens are not tracked in the live chat usage path despite pricing supporting them — if providers report them only inside usage metadata fields that the chat loop ignores, cost could be mis-stated; (4) zero-price local model (`ollama`) is listed but not implemented and requires host resources; (5) infrastructure cost estimate `200 micro-USD/request` is a placeholder, while each AI agent request can make many provider calls and tool/file round-trips; terminal containers and storage are not included in request pricing; (6) payment fees (2.9% + $0.30 assumed) are only estimates and vary by provider/jurisdiction/cross-border cards; annual pricing discounts (annual = 10× monthly) need the same fee/margin analysis; (7) chargebacks/refunds/credit expiry and unused included credits affect realised revenue; (8) free plan 100 NAC and 40 requests/day has a real provider cost with zero revenue; it is bounded per user but not per cost — 40 requests on a free-eligible model must be monitored, and abuse via account creation is controlled only by Firebase identity (no payment/identity verification).
- **Credit consumption vs plan limits interaction:** plans combine included credits with daily request counts, tool-call caps, and model tier caps. The relationship between daily request limits and credit depletion must be explicit (whichever binds first wins). Included credit reset policy (monthly grant on billing renewal vs daily drip) is not defined; expiry policy for `free`, `included`, `promo` vs `purchased` is not defined beyond a comment that purchased "never expire silently".
- **Trial terms:** `TRIAL_DEFAULTS` (7 days, 500 NAC, tier 2, all modes) is not attached to any plan (`trialDays: 0` everywhere) and has no anti-abuse eligibility rule. Free plan having `agent` disabled conflicts with no live enforcement. Trial eligibility and conversion are product decisions to confirm before implementation.
- **Mixed currency/unit:** WIP stores plan/pack prices in micro-USD but credits in NAC; ledger/wallet should use integer micro-USD for accounting and expose NAC for UI, or integer NAC consistently — pick one and document conversion boundaries to avoid rounding drift. 1 NAC = $0.001 is the stated invariant.
- **Provider availability and cost concentration:** OpenRouter-only means one API key failure halts all paid usage; direct provider keys are absent, so premium tier models advertised in defaults cannot be served directly even though OpenRouter may route some of them. Confirm whether launch uses OpenRouter for all models (with its markup/fee structure) or direct integrations per provider; pricing must include whichever fee applies.
- **Existing live limits conflict:** today's flat daily budget ($1 / 250 k tokens) applies to all users, including free. Once plans launch, the legacy limit must be reconciled so paid users are not blocked by the free-era Redis budget and free users are constrained by plan quotas. Running both without reconciliation would cause inconsistent enforcement (and potential free usage above plan limits or paid users blocked).
- **Rounding and minimum charge:** ceil-to-credit + 1-credit minimum on any cost > 0 is margin-positive and simple; ensure zero-cost models genuinely cost zero (the test asserts credits 0). Check that free-eligible providers with zero priced tokens do not accidentally bypass reservation/minimum rules.

**Profitability controls that must exist before launch:** versioned pricing config, admin margin floor enforcement (already in WIP pure function), per-request usage/cost records reconciled with provider invoices, dashboards for revenue vs provider cost by model/plan, alerts when effective margin < floor, and manual admin price overrides with audit log. Target margin 55%, floor 40% should be stored as configuration, not constants baked into code paths.

---

## Report F — Environment, Infrastructure, Dependencies, and Test Readiness

### F.1 Environment configuration (current `.env.example` inventory)

| Component | Variables (as documented) | Billing implications |
| :--- | :--- | :--- |
| Gateway | `PORT`, `FRONTEND_URL`, `AUTH_SERVICE`, `PROJECT_SERVICE`, `FILE_SERVICE`, `AI_SERVICE`, `REDIS_URL`, `UPSTREAM_TIMEOUT_MS`, `NODE_ENV`, rate-limit thresholds (`LOGIN_RATE_LIMIT_MAX`, `WRITE_RATE_LIMIT_MAX`, `IMPORT_RATE_LIMIT_MAX`, `EXPORT_RATE_LIMIT_MAX`), `INTERNAL_SECRET` | No billing service URL/route; `TERMINAL_SERVICE` exists in code but is not listed in `.env.example` (defaults to `http://127.0.0.1:8005`). Webhook route will need raw-body handling at gateway or service; no payment env vars yet. |
| AI | `PORT`, `MONGODB_URI`, `REDIS_URL`, `NODE_ENV`, `OPENROUTER_API_KEY`, `AI_MODEL`, `FILE_SERVICE_URL`, `AI_REQUESTS_PER_HOUR`, `AI_DAILY_TOKEN_LIMIT`, `AI_DAILY_COST_LIMIT_USD`, `AI_INPUT_COST_PER_1K_USD`, `AI_OUTPUT_COST_PER_1K_USD`, `INTERNAL_SECRET`, `HOST` | No pricing/margin/billing env vars, no other provider keys, no payment provider keys/webhook secrets. Plan/pricing defaults live in code seeds, not env. |
| Auth | `PORT`, `MONGODB_URI`, `REDIS_URL`, `NODE_ENV`, `INTERNAL_SECRET`, `HOST` | Firebase credentials via local `serviceAccountKey.json`; no admin role config. |
| Project | `PORT`, `MONGODB_URI`, `REDIS_URL`, `FILE_SERVICE`, `NODE_ENV`, `INTERNAL_SECRET`, `HOST` | — |
| File | `PORT`, `MONGODB_URI`, `REDIS_URL`, `NODE_ENV`, `STORAGE_QUOTA_BYTES` (0 unlimited), `QUOTA_LOCK_TTL_MS`, `QUOTA_LOCK_WAIT_MS`, `INTERNAL_SECRET`, `HOST` | Plan-based storage quotas would need service-to-service plan lookup or entitlement snapshot at gateway/header; not implemented. |
| Terminal | `PORT`, `MONGODB_URI`, `REDIS_URL`, `FILE_SERVICE_URL`, `PROJECT_SERVICE_URL`, `NODE_ENV`, `INTERNAL_SECRET`, `HOST`, `NEXPULSE_TERMINAL_IMAGE`, `NEXPULSE_TERMINAL_NETWORK`, `NEXPULSE_TERMINAL_MAX_SESSIONS_PER_USER` (3), `_TOTAL` (8), `_MAX_CONTAINERS_PER_USER` (3), `_TOTAL` (8), `_MAX_SESSIONS_PER_PROJECT` (3), container memory/CPU/PID/storage, per-user/total/per-project aggregate memory/CPU/PID budgets, creation limits/windows, max session duration (4 h), idle timeout (30 min), idle warning (5 min), reconnect grace (5 min), reservation lease (2 min), orphan sweep (30 s), `NEXPULSE_WORKSPACE_ROOT`, `NEXPULSE_WORKSPACE_MAX_FILES` (50 000); optional egress acknowledgement `NEXPULSE_TERMINAL_EGRESS_POLICY` | Limits are global env, not plan-driven; no billing metering of terminal usage. |
| Frontend | `VITE_SERVER_URL`, optional `VITE_TERMINAL_URL`, public Firebase web identifiers | No billing/pricing UI vars; plans/packs must come from API, not env or hardcoded arrays. |
| Mobile | `EXPO_PUBLIC_API_URL`, optional `EXPO_PUBLIC_TERMINAL_URL`, `EXPO_PUBLIC_FIREBASE_API_KEY` | No billing UI/services yet. |

### F.2 Infrastructure

- `backend/docker-compose.yml` defines only Redis 7 (`appendonly yes`, loopback port binding, named volume). MongoDB and all services run on the host via `backend/start-all.mjs` (auth, file, project, ai, terminal + gateway) or separately with nodemon. There is no container image for the services, no reverse proxy/TLS termination in repo, no process manager for production, no payment provider or billing infra.
- CI: `.github/workflows/ci.yml` exists (not modified); test commands are `node --test` for Node packages and `npm test`/`vite build` for frontend. There is no billing CI job or integration database in the repo; any persistence/billing tests will need either an ephemeral MongoDB/Redis test setup or pure-unit + mocked-dependency patterns matching existing AI service tests (`chatModel.test.js`, `conversationController.test.js`, etc., which stub models/Redis).
- AI service dependencies: `@langchain/openrouter`, `@langchain/core`, `@langchain/langgraph`, `langchain`, `express`, `mongoose`, `zod`, `dotenv`. No payment SDK, no other LLM provider SDK, no `stripe`/`razorpay`/`paddle` package, no transaction helper.
- Frontend dependencies: React 19, Redux Toolkit, Vite 8, Tailwind 4, Monaco, xterm, Socket.IO client, axios, Firebase — no payment UI SDK or charting library yet for an admin dashboard (can be built with existing stack).
- Timeouts/limits relevant to billing: gateway→AI 180 s, AI server request timeout 180 s, AI JSON body 512 kb, gateway AI JSON 64 kb, message max 4000 chars, conversation max 100 messages, proposal TTL index, Redis quota lock TTL 15 s/wait 10 s.

### F.3 Test coverage and required new tests

**Existing relevant tests:** 18 pure billing-core tests (passing); AI service tests for model validation, conversations, editor context, diffing, file tools/proposals; frontend 161 unit tests (160 pass, one pre-existing `deep-ocean` contrast failure); E2E Playwright suite exists for main workspace flows. No auth/project/file/terminal integration tests were run in this audit, and no gateway tests were run.

**Test categories required before monetisation (must not simulate payment success in app code; provider interactions should be tested with a fake/sandbox adapter or signed test webhook fixtures):**

1. **Pure domain tests (extend existing `billingCore.test.js`):** all pricing edge cases (tiny costs, huge token counts, cached/reasoning inputs, rounding boundaries, margin clamp attempts, negative/invalid config), subscription state transitions (trial end, period end, past_due grace, cancel, resume), bucket allocation across all four buckets with expiries and insufficient balance, reservation math (worst-case reserve, partial settle, refund, zero-cost, minimum charge), idempotency key behavior.
2. **Persistence/integration tests (Mongo + Redis, ideally ephemeral):** model/plan/pack seed idempotency and admin override preservation; wallet atomic reserve/settle/refund under concurrency (parallel requests cannot overdraw; total ledger sum equals wallet balances per bucket); non-negative balance invariant; ledger immutability (no update/delete APIs, compensating entries only); unique index conflicts for ledger idempotency key, active subscription, webhook event; reservation expiration/crash sweeper; monthly allowance reset and bucket expiry.
3. **AI chat billing integration tests (HTTP/SSE with mocked provider):** entitlement rejects before provider call for disallowed mode/model/plan and insufficient balance; model list filtered by plan with pricing/availability metadata; reserve before call, settle actual reported usage with margin, refund unused on shorter output, release on provider error/cancel/client disconnect; replay of same `turnId` is free and idempotent; concurrent duplicate turn does not double-charge; estimated-usage fallback flags `estimated` and applies documented settlement policy; legacy daily budget reconciliation with plan limits; proposal approve/reject/rollback policy.
4. **Payment/webhook tests (fake provider adapter + signed fixtures):** checkout creation maps plan/pack server-side (client cannot pass arbitrary amount); webhook signature verification (valid/invalid/missing, raw body intact); idempotent replay of same event id (no duplicate subscription/credits); out-of-order events; subscription created/updated/canceled/deleted, invoice paid/failed, refund/chargeback, one-time pack purchase; unknown events acknowledged safely; webhook secret not logged; failure/retry path.
5. **Admin authorization tests:** non-admin denied (401/403) on every admin route; admin allowed via DB role; role cannot be self-assigned at registration/profile update; all admin mutations audited; pricing margin floor cannot be set below 0.40 via API; plan/credit adjustments idempotent and ledgered.
6. **Gateway tests:** `/api/billing` requires session; proxy forwards identity and strips client headers; webhook route bypasses cookie auth but enforces signature; rate limits for billing mutations; error mapping; SSE streaming through proxy preserves abort/timeout behavior.
7. **Frontend/mobile tests:** plans/packs render from API (no hardcoded prices), entitlement-aware model picker (locked models explain upgrade, allowed models selectable), insufficient-credit UX, billing dashboard/ledger rendering, empty/error/loading states, checkout redirect initiation (no success assumed client-side — success only from server state), admin dashboard gating; preserve existing test suite and resolve or explicitly baseline the pre-existing `deep-ocean` failure separately (do not loosen contrast checks).
8. **End-to-end sandbox checklist (post-provider selection):** real sandbox/test-mode payment flow, webhook via tunnel/CLI, cancellation and renewal, refund, reconciliation of provider invoice vs `UsageRecord`/ledger, margin report accuracy. Until then, all payment features must be labelled **implemented but not verified** or **blocked**.

### F.4 Existing bugs/gaps observed (documented, not fixed in this phase)

- `ai/src/index.js` health/ready checks only `OPENROUTER_API_KEY`; adding providers requires updating readiness semantics.
- `models.controller.js` `listModels` returns unfiltered OpenRouter catalog; provider failures surface through shared error handler.
- Frontend tests have one pre-existing theme contrast failure (`deep-ocean`), unrelated.
- Mobile SSE event handling mismatch (`status/delta/proposal` vs server `start/message/tool_result/proposal_created/usage/done`) noted in A.8; unfixed.
- `terminal` env `.env.example` not listing gateway's `TERMINAL_SERVICE` variable is minor documentation drift (not billing).
- `pricing.js`/`defaults.js` comments describe DB persistence, admin dashboard, and OpenRouter sync that do not exist; treat comments as design intent, not implemented behaviour.
- Uncommitted working-tree changes span many files; no commit baseline exists for the billing WIP. Prompt 02 should establish a deliberate, reviewable change set without discarding existing user changes.

---

## Dependency Map for the Billing Build

```text
Frontend/Mobile (pricing, wallet, model locks, checkout UI)
        │  (must fetch from API; no hardcoded plan/pack values)
        ▼
Gateway /api/billing/* (protect; admin routes need admin role; webhooks need raw body + signature)
        │  x-user-id + internal secret
        ▼
AI service — billing module (sole authority)
  ├── Catalog: plans, trials, packs, model catalog, pricing config (MongoDB, seeded from defaults)
  ├── Entitlements: resolve plan/subscription, mode/model access, limits (extend WIP entitlements.js)
  ├── Wallet + Ledger: buckets, reserve → settle/refund/release, atomic non-negative, immutable entries
  ├── Usage/Profitability: per-request UsageRecord + margin reports + reconciliation
  ├── Provider Registry: OpenRouter adapter (exists) → direct provider adapters (missing)
  ├── Payment Adapter: provider unselected (blocked) + webhook handler + idempotency store
  └── Admin API + audit log
        │
        ├── AI chat path hooks (before provider call: authz + limits + reserve; per step: usage; finally: settle/release)
        ├── Proposals/policies (gate/decide metering)
        ├── Terminal/file limits (plan-aware limits if in scope; service-to-service entitlement lookup)
        └── Legacy aiUsage.js throttle reconciliation (keep/retire explicitly)

Auth service: add admin role (or separate admin allowlist); session reads plan from DB (not session snapshot)
```

**Ordering constraints:**

1. Persistence + seeding + pricing/model catalog + provider registry must exist before wallet debits can be meaningful.
2. Entitlement resolution and atomic wallet/ledger reserve/settle/refund must be wired into `chat` (and model list filtering) before charging anything.
3. Admin role/authorization must exist before any admin endpoint is exposed.
4. Payment provider selection + credentials + webhook security must be resolved before checkout can be built or verified; until then payment code stays unrouted/disabled by configuration, never simulated.
5. Frontend billing surfaces come after stable read APIs (plans, wallet, usage, subscription) and must not embed prices/limits.

---

## Scope of PROMPT 02 (exact boundary)

Based strictly on the gaps above, PROMPT 02 should cover the **foundation/backend billing data and authority layer**, without attempting the payment flow while the provider is unselected:

**In scope for Prompt 02:**
1. Complete the billing core by adding the missing Mongoose models/schemas and idempotent seeding for: Plan, CreditPack, PricingConfig, ModelCatalog, Subscription (including trial fields), Wallet, WalletLedgerEntry, Reservation, UsageRecord (plus placeholders/schema only where payment-dependent: Payment/Order, WebhookEvent, AdminAuditLog if Prompt 02 includes admin scaffolding).
2. Keep billing inside `backend/services/ai/src/billing/`, extending the existing `money.js`, `pricing.js`, `entitlements.js`, `defaults.js` rather than duplicating them; add `models.js` and persistence/handler modules.
3. Implement the authoritative wallet/ledger operations: atomic reserve (worst-case estimate), settle (actual provider usage at configured margin, integer micro-USD/NAC), refund unused, release on failure/cancel, idempotency keys, bucket ordering, non-negative invariant, reservation expiry handling.
4. Implement entitlement/plan resolution service reading DB catalogs and subscription state, model/mode gating, and user-facing read APIs (plans, packs, model catalog filtered/priced for the user, wallet/subscription/usage/ledger summary) mounted through the gateway under `/api/billing` with `protect`.
5. Wire entitlement checks and model filtering into the existing AI model-list endpoint and prepare the chat pipeline hooks (entitlement/limit check + reserve before provider call, usage recording per step, settle/refund/release in all exit paths) with the documented policy for estimated usage, legacy `aiUsage.js` reconciliation, and replay/no-charge semantics.
6. Add admin authorization foundation and admin configuration endpoints only if included in Prompt 02's explicit spec — at minimum design and role storage; never expose unauthenticated admin mutation.
7. Tests for all of the above (unit + mocked/persistence tests following existing test patterns), keeping existing tests green (except documented pre-existing frontend theme failure if not in Prompt 02 scope).

**Explicitly out of scope for Prompt 02 (deferred to later prompts):** payment provider selection/integration/checkout/webhooks (blocked on merchant approval and credentials), multi-provider LLM adapters beyond the existing OpenRouter path (until API keys/decisions exist), frontend pricing/billing dashboard UI design changes, terminal/storage plan enforcement unless separately specified, and any schema modifications to unrelated services.

**Open decisions required from the product owner before/while implementing Prompt 02:**
- Payment provider and merchant jurisdiction (blocks all payment/webhook work).
- Whether launch models are served solely via OpenRouter or via direct provider keys, and current verified model prices.
- Credit expiry/reset policy for free/included/promo buckets, and purchased-credit non-expiry policy.
- Whether terminal sessions, storage, and proposal apply/rollback are included in plan limits/metering or unmetered.
- Trial eligibility and anti-abuse rule; `past_due` grace behavior.
- Exact scope of admin endpoints in Prompt 02 vs a later prompt.
