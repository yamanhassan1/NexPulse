# Service Lifecycle

## Current process model

`backend/start-all.mjs` builds the configured terminal sandbox image, starts
the auth, file, project, AI, and terminal services concurrently, and waits for
each service's dependency-aware `/ready` endpoint. It starts the gateway only
after all backend services are ready.

At runtime, the supervisor checks each service's readiness endpoint. After a
configurable number of consecutive failures, it marks the service degraded,
stops it, and applies the same bounded restart policy used for an unexpected
process exit. If restart attempts are exhausted, the complete stack shuts down
and the orchestrator exits unsuccessfully.

Startup/readiness failures are fail-fast: startup is cancelled, already-started
children are stopped, and the orchestrator returns a non-zero exit code. Runtime
restarts are only attempted after a service has reached readiness at least once.

## Required and optional services

Each backend service is required unless its orchestrator entry marks it
optional. The gateway is always required.

A required service that fails readiness causes startup to fail fast. The
orchestrator stops already started children and exits with a non-zero code.

An optional service that fails readiness is cleaned up and does not fail
startup. The orchestrator continues and still starts the gateway.

The current local development stack starts the auth, file, project, AI, and
terminal services as required before starting the gateway.

## Configuration

These settings are read by the process running `node backend/start-all.mjs`.
Unset values use the defaults below. Invalid values fail startup rather than
silently selecting a fallback.

| Environment variable | Default | Purpose |
| --- | ---: | --- |
| `NEXPULSE_STARTUP_TIMEOUT_MS` | `15000` | Maximum time for one service to become ready |
| `NEXPULSE_STARTUP_POLL_INTERVAL_MS` | `250` | Readiness polling interval during startup |
| `NEXPULSE_HEALTH_CHECK_INTERVAL_MS` | `5000` | Runtime readiness-check interval |
| `NEXPULSE_HEALTH_FAILURE_THRESHOLD` | `3` | Consecutive runtime failures before restart |
| `NEXPULSE_RESTART_MAX_ATTEMPTS` | `3` | Runtime restarts per service; `0` disables restart |
| `NEXPULSE_RESTART_BASE_DELAY_MS` | `500` | First restart delay |
| `NEXPULSE_RESTART_MAX_DELAY_MS` | `10000` | Maximum exponential backoff delay |
| `NEXPULSE_RESTART_STABILITY_MS` | `60000` | Stable-ready period after which the restart count resets |
| `NEXPULSE_SHUTDOWN_GRACE_MS` | `10000` | Grace period before a child process is forcefully terminated |

Restart delays use capped exponential backoff with jitter. A service that
remains ready for the stability period receives a fresh restart budget.

Terminal session quotas, idle cleanup, reconnect grace, and network policy are
documented in [TERMINAL_GOVERNANCE.md](./TERMINAL_GOVERNANCE.md).

## Health semantics

- `/health` is a liveness/status endpoint and reports dependency state.
- `/ready` reports whether a service can accept its expected work.
- The supervisor gates startup and runtime health on `/ready`, not merely on an
  open TCP port.
- Current backend `/ready` responses include the service's essential
  dependencies. The AI service also requires provider configuration; the
  terminal service requires MongoDB, Redis, and a working Docker runtime/image.

The supervisor starts independent backend processes concurrently. The gateway
is ordered after them because it routes requests to those services.

## Limitations

- The supervisor is a local development process manager, not a distributed
  production orchestrator. Production deployments should use their platform's
  process manager and health checks.
- Startup failures are reported and shut down; automatic restart applies to
  runtime failures after readiness.
- Runtime probes detect readiness failures, but do not collect resource metrics.
- The currently running local terminal service has reported Docker runtime
  unavailable at startup even though Docker is available from the shell. Its
  readiness issue remains unresolved until process-level diagnostics confirm
  the cause.

## Verification

- Lifecycle unit tests cover startup, readiness, restart exhaustion, repeated
  shutdown, and forced-termination failures.
- A real OS process test spawns a stubborn parent and a spawned grandchild,
  waits beyond the shutdown grace period, and verifies both process IDs exit.
