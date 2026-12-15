# Terminal Security

## Authentication and project access

- The gateway validates the cookie-backed Redis session for Socket.IO polling
  and WebSocket requests and enforces the configured origin allowlist.
- The terminal service accepts gateway internal headers or validates the
  session cookie against Redis.
- The browser never receives `INTERNAL_SECRET`.
- Project ownership is checked by the project service for the authenticated
  user. The file service independently scopes workspace manifests and writes by
  both project ID and owner.
- The frontend never supplies a filesystem path. The terminal service derives
  a separate host workspace from the authenticated user and authorized project.
- The requested shell is validated against the `bash`/`zsh`/`sh` allowlist; no
  client-supplied command, image, mount, or container flag is accepted.
- Input, resize, and output are associated with the authenticated socket's
  in-memory session. `terminal:write` rejects non-string frames and strings over
  64 KiB. Disconnect stops its container and PTY; loss of project access stops
  every terminal for that workspace.
- File writes use workspace revisions. Conflicting editor/terminal changes are
  reported and are not overwritten automatically.

The terminal service binds to loopback by default. In production, set the same
strong `INTERNAL_SECRET` for gateway and internal services; production startup
fails closed when it is missing or too weak. Do not expose an open development
service beyond localhost.

## Container isolation

Each PTY runs in a Linux Docker container with UID/GID 10001 and:

- only its selected project workspace mounted writable at `/workspace`;
- a read-only container root filesystem and writable bounded tmpfs for `/tmp`
  (1 GiB) and `/home/nexpulse` (256 MiB);
- dropped Linux capabilities (`--cap-drop=ALL`) and
  `no-new-privileges`;
- per-container limits of 1 GiB memory, 2 CPUs, and 256 processes by default,
  plus Redis-enforced aggregate user/host/project budgets and creation rate
  limits;
- no Docker socket, host root filesystem, backend credentials, or
  `INTERNAL_SECRET`.

The container gets only the `HOME`, locale, terminal, and project-scoped
package/toolchain cache variables it needs. SDK caches live under
`/workspace/.nexpulse`; they persist with the workspace but are excluded from
MongoDB synchronization.

The default development `bridge` network permits package downloads. Set
`NEXPULSE_TERMINAL_NETWORK=none` to disable container networking. Only `bridge`
and `none` are accepted. Production startup refuses `bridge` unless
`NEXPULSE_TERMINAL_EGRESS_POLICY=deployment-managed`, acknowledging that
firewall egress controls are configured outside the application.

## Disk and cleanup

Docker Desktop on Windows does not support overlay2 `--storage-opt size=...`;
`NEXPULSE_TERMINAL_STORAGE_OPT=true` is therefore opt-in for hosts whose storage
driver supports it. The application enforces workspace file-count and file
service storage limits, but an operator must monitor host disk usage for
package caches and build artifacts. Containers are removed on session close,
idle expiry, maximum duration, project deletion, or orphan recovery.

Docker Desktop with a Linux container runtime and the
`nexpulse-terminal:dev` image is required. Startup fails readiness checks when
the runtime or image is unavailable; there is no host-shell fallback.

Containers are isolated from the host filesystem except for the selected
project bind mount, but container isolation still depends on the security of
the Docker daemon and host. Bridge networking allows user code to make
outbound connections, so production deployments should combine the policy flag
with network egress filtering.
