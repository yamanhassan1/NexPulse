# AI Security Model

## Purpose

Summarize the security controls around the AI surface.

## Architecture

Browser -> Gateway -> AI service -> OpenRouter -> AI tools -> File service ->
MongoDB -> SSE -> Browser.

## Component responsibilities

- Gateway: CORS, CSRF, auth, proxying, timeouts.
- AI service: internal auth, validation, limits, sanitization, approvals.
- File service: ownership checks and revision conflicts.
- Browser: editor context redaction.

## Data flow

Requests carry user identity via internal headers; AI tools call the file service
with the same internal credential.

## API endpoints

- AI routes under `/api/ai/*`.

## Source files

- `backend/shared/src/http/internalAuth.js`
- `backend/gateway/src/index.js`
- `backend/services/ai/src/index.js`
- `backend/services/ai/src/utils/editorContext.js`
- `backend/services/ai/src/utils/aiUsage.js`
- `backend/services/ai/src/middleware/aiChatLimiter.js`

## Data models

- Usage counters in Redis keyed by user hash per day; request counters per hour.

## Authentication and authorization

Internal service authentication via shared secret; user and project ownership
enforced; file access boundaries enforced by file service.

## Error handling

401 internal, 400 validation, 413 oversize, 429 limits, 503 usage store.

## Configuration

`INTERNAL_SECRET`, `NODE_ENV`, `HOST`, usage limits, provider key.

## Testing procedures

Shared internal auth tests, AI service tests, gateway tests.

## Known limitations

- Prompt injection defenses are heuristic; no model-level output filtering yet.
- Sensitive file exclusions are path-based.

## Security controls

- Internal service authentication: shared secret required in production; dev
  open mode documented.
- User and project ownership enforcement: enforced before tools run.
- File access boundaries: file service checks user/project ownership.
- Prompt-injection defenses: editor context redaction and sensitive path exclusion;
  no additional model-level instruction filtering beyond tool schemas.
- Sensitive file exclusions: `.env`, credential files, private keys.
- Tool permission boundaries: Ask is read-only; Build/Agent may propose; proposing
  never writes directly.
- Ask/Build/Agent restrictions: per-mode tool sets and tool-call limits.
- Approval requirements: Build/Agent changes require approval before apply.
- Rollback and revision protection: before-content snapshots and revision checks.
- Token and cost limits: daily token and cost budgets with Redis counters.
- Rate limiting: per-user hourly AI request limit.
- Secret handling: backend-only secrets; VITE_ prefix never used for server secrets.
- SSE security: gateway timeout, abort handling, no buffering.
- Production configuration: fail fast on missing or weak internal secret.

## Production configuration

`NODE_ENV=production` requires a strong shared secret; missing or weak values stop
boot. Internal services bind to loopback by default.