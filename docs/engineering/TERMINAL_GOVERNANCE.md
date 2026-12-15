# Terminal Session Governance

## Limits and timeouts

The terminal service enforces these configurable defaults:

| Environment variable | Default | Valid range |
| --- | ---: | ---: |
| `NEXPULSE_TERMINAL_MAX_SESSIONS_PER_USER` | `3` | 1–100 |
| `NEXPULSE_TERMINAL_MAX_SESSIONS_TOTAL` | `8` | 1–1000 |
| `NEXPULSE_TERMINAL_IDLE_TIMEOUT_MS` | `1800000` (30 minutes) | 1 second–24 hours |
| `NEXPULSE_TERMINAL_RECONNECT_GRACE_MS` | `300000` (5 minutes) | 1 second–30 minutes |
| `NEXPULSE_TERMINAL_RESERVATION_LEASE_MS` | `120000` (2 minutes) | 30 seconds–10 minutes |
| `NEXPULSE_TERMINAL_MAX_SESSIONS_PER_PROJECT` | `3` | 1–100 |
| `NEXPULSE_TERMINAL_MAX_CPU_MILLICORES_PER_USER` | `6000` | 100–100000 |
| `NEXPULSE_TERMINAL_MAX_MEMORY_MB_PER_USER` | `3072` | 128–1048576 |
| `NEXPULSE_TERMINAL_MAX_PIDS_PER_USER` | `768` | 16–100000 |
| `NEXPULSE_TERMINAL_MAX_CPU_MILLICORES_TOTAL` | `16000` | 100–1000000 |
| `NEXPULSE_TERMINAL_MAX_MEMORY_MB_TOTAL` | `8192` | 128–10485760 |
| `NEXPULSE_TERMINAL_MAX_PIDS_TOTAL` | `2048` | 16–1000000 |
| `NEXPULSE_TERMINAL_MAX_CPU_MILLICORES_PER_PROJECT` | `6000` | 100–100000 |
| `NEXPULSE_TERMINAL_CREATION_LIMIT` | `10` per window | 1–1000 |
| `NEXPULSE_TERMINAL_CREATION_WINDOW_MS` | `60000` | 1 second–1 hour |
| `NEXPULSE_TERMINAL_MAX_SESSION_DURATION_MS` | `14400000` (4 hours) | 1 minute–24 hours |
| `NEXPULSE_TERMINAL_IDLE_WARNING_MS` | `300000` | 1 second–1 hour |

These are starting defaults, not a capacity guarantee. Each terminal container
is also bounded to 1 GiB memory, 2 CPUs, and 256 processes. Measure the target
host and lower the aggregate limit when its available resources require it.
`NEXPULSE_TERMINAL_MAX_SESSIONS_TOTAL` is enforced across processes sharing the
same Redis reservation namespace. With multiple deployment hosts sharing that
namespace, the limit is deployment-wide (stricter than a per-host limit).

## Reservation and failure behavior

Before creating a project workspace or container, the terminal service reserves
one session slot using a single Redis Lua operation. It atomically checks and
updates the per-user and aggregate sorted-set indexes. Expired leases are
removed during reservation; a renewable lease bounds stale reservations after
a service crash. Reservations are released when sessions close, exit, are
revoked, or exceed an idle/disconnection timeout.

Capacity is fail-closed: a full quota returns an explicit capacity error, and
an unavailable Redis reservation store prevents new sessions. Running sessions
renew their leases; after two consecutive renewal failures, the session is
stopped rather than allowing an uncounted terminal to continue.

## Idle and reconnect lifecycle

Terminal input and shell output reset the idle timer. A session with no activity
is stopped after the configured idle timeout. Closing a terminal tab sends an
explicit close event and releases its resources. A transient network disconnect
keeps the existing PTY, container, project workspace, and slot for the
reconnect grace period. Socket.IO connection-state recovery is enabled for that
period, and its authentication middleware is rerun on recovery. A valid
reconnection resumes the same session; it does not create another container.
After the grace period, the session is terminated and its slot is released.

The session is still process-local: this does not provide PTY migration or
recovery after the terminal service process itself restarts. The Redis lease
prevents stale capacity accounting, but a restarted service cannot resume the
old shell process.

Before idle termination, the terminal receives a sanitized `terminal:idle-warning`
event. Active shell input/output extends the idle deadline. A separate maximum
session-duration timer closes sessions after the configured duration.

## Container network policy

Development defaults to Docker `bridge` networking so package downloads work.
In production, the default is `none`. Production `bridge` must be explicitly
selected and accompanied by:

```text
NEXPULSE_TERMINAL_EGRESS_POLICY=deployment-managed
```

That setting is an acknowledgement only; it does not create or verify an
allowlist. The production operator must configure deny-by-default egress in the
host firewall, Docker network, or deployment platform and allow only the
required destinations. Do not treat Docker bridge mode or CORS as egress
controls. Without an enforced egress policy, use `NEXPULSE_TERMINAL_NETWORK=none`
and accept that package downloads will be unavailable.

## Configuration example

```dotenv
NEXPULSE_TERMINAL_MAX_SESSIONS_PER_USER=3
NEXPULSE_TERMINAL_MAX_SESSIONS_TOTAL=8
NEXPULSE_TERMINAL_IDLE_TIMEOUT_MS=1800000
NEXPULSE_TERMINAL_RECONNECT_GRACE_MS=300000
NEXPULSE_TERMINAL_RESERVATION_LEASE_MS=120000
```

The development environment template is
[`backend/services/terminal/.env.example`](../../backend/services/terminal/.env.example).

## Container and telemetry controls

The Docker executor sets memory, memory reservation, CPU, PID, container
root-storage, tmpfs, capability, and user-isolation limits. Project workspace
and sync limits bound persistent project disk data. The terminal reserves CPU, memory, and PID budgets
atomically in Redis before container startup.

Package-manager and SDK caches (npm, Yarn, pnpm, Corepack, pip, Go, Cargo,
Maven, Gradle, NuGet/.NET, RubyGems, Composer, and XDG) are redirected to
`/workspace/.nexpulse`. They persist with the project workspace across container
restarts, are never uploaded to MongoDB, and stay outside the tmpfs home
directory. `NEXPULSE_WORKSPACE_MAX_FILES` (default 50,000) bounds the local scan,
and synchronization is split into requests of at most 400 changes / 12 MiB to
match the file-service workspace sync limits.

The internal `/metrics` endpoint reports active sessions and containers, users
with active sessions, maximum sessions for one user, configured reservations,
Docker `stats` observations, creation failures, limit violations,
termination reasons, idle and disconnect expirations, and cleanup failures.
It does not expose terminal input, file contents, cookies, or user IDs.
