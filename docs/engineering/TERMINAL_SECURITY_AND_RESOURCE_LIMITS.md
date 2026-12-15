# Terminal Security and Resource Limits

This document maps the security and resource controls applied to NexPulse
terminal containers, the terminal service, and their failure paths.

The network posture itself is specified separately in
[Terminal Network Policy](./TERMINAL_NETWORK_POLICY.md).

## Container isolation baseline

Every terminal container is created with the following least-privilege baseline:

- `--read-only` root filesystem; writable state is limited to `/tmp` and the
  non-root home directory via `tmpfs`.
- `--cap-drop=ALL` capability set.
- `--security-opt=no-new-privileges:true`.
- No `--privileged` mode and no Docker control-socket mount. The terminal service
  shells out to the Docker CLI (`docker run`) and never shares the host socket.
- Container user `10001:10001` (non-root) with an isolated home directory.
- Resource ceilings: memory, memory reservation, CPU, and PID limit. Overlay
  storage quotas (`--storage-opt`) are opt-in because Docker Desktop rejects them.

These settings are produced by the Docker executor and covered by unit tests in
`backend/services/terminal/test/docker-executor.test.js`.

## Filesystem and workspace isolation

- Each container receives exactly one bind mount: the owner-scoped workspace
  root for that user and project
  (`NEXPULSE_WORKSPACE_ROOT/<userId>/<projectId>`).
- The project bind mount `/workspace` is writable so the shell can scaffold
  apps and install dependencies. The container root filesystem stays read-only.
  Package-manager caches live in `/workspace/.nexpulse` and are not synchronized.
- The executor validates that the mount source stays inside an allowed root and
  rejects path traversal, symlink escapes, and absolute or drive-absolute paths.
- The PTY runs with a minimal platform allowlist environment and never forwards
  service secrets, database URIs, Redis credentials, or internal tokens into the
  container.
- Workspace state files and sync state are stored outside the mounted project
  content and are cleaned up with the session.

Cross-project or cross-user filesystem access is prevented by the per-owner
mount layout and the safe-target validation; the terminal executor test suite
asserts the isolation arguments.

## Secret and environment exposure

- Container runtime environment contains `HOME`, `TERM`, `PATH`, package-manager
  cache locations, and a sandbox git identity.
- Service credentials (internal secret, MongoDB URI, Redis URL) are never passed
  to the container.
- PTY environment is allowlisted per platform.

## Session termination and cleanup security

- Idle, maximum-duration, disconnect-expiry, and revocation terminations all run
  the same idempotent cleanup path: PTY stop, container stop, workspace release,
  reservation release.
- Container stop failures are counted and reported through the terminal metrics
  and recovery sweep; a failed stop never crashes the service and does not leave a
  running reservation orphaned.
- Project deletion terminates live sessions for the project before workspace and
  file cleanup.

## Operational limits

- Resource budgets are enforced through Redis reservations before container
  creation and surfaced as capacity errors.
- Terminal metrics expose active sessions, containers, cleanup failures, idle
  terminations, and disconnect expirations without leaking terminal content.

## Related documents

- [Terminal Network Policy](./TERMINAL_NETWORK_POLICY.md)
- [Terminal Session Governance](../engineering/TERMINAL_GOVERNANCE.md)
- [Security Model](../backend/security.md)