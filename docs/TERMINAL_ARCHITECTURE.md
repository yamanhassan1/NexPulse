# Terminal Architecture

## Runtime flow

```text
ProjectView
  -> ProjectTerminal (tabs, split panes, shell picker, search, actions)
  -> TerminalView (one xterm.js instance + one Socket.IO connection per tab)
  -> Socket.IO at the configured gateway URL, path /socket.io
  -> gateway session and origin checks
  -> terminal service on its private service port
  -> project ownership check and MongoDB workspace synchronization
  -> node-pty running `docker run` with a non-root shell container
  -> /workspace bind-mounted to this owner's selected project workspace
  -> terminal:data events rendered by xterm.js
```

The terminal service owns Socket.IO and attaches it to the same HTTP server
that listens on `PORT` (8005 by default). The browser connects to the API
gateway (8000 by default); it must not connect directly to the private terminal
service. `backend/start-all.mjs` starts both services.

## Session model

The terminal service keeps sessions in memory, keyed by Socket.IO connection
ID. `terminal:init` verifies project ownership through the project service,
materializes the MongoDB-backed files into an owner/project-specific workspace,
and starts the selected shell (`bash`, `zsh`, or `sh`) in a Linux Docker
container with that directory mounted as `/workspace`. The selection is
validated against that allowlist on the server; the browser cannot pass an
arbitrary command. Each frontend tab has a separate PTY/container, while
sessions for the same owner and project share the same synchronized workspace.

Sessions have a bounded lifetime. Each session tracks the last meaningful
activity (lastActivityAt, refreshed by PTY output, user input, and session
initialization) and expires through a configurable idle timeout
(NEXPULSE_TERMINAL_IDLE_TIMEOUT_MS, default 30 minutes) or a maximum duration
(NEXPULSE_TERMINAL_MAX_SESSION_DURATION_MS, default 4 hours). An idle warning
(NEXPULSE_TERMINAL_IDLE_WARNING_MS, default five minutes before idle expiry) is
emitted to the client before termination.

Browser disconnects arm a reconnection grace period
(NEXPULSE_TERMINAL_RECONNECT_GRACE_MS, default 5 minutes). While the grace
window is open, `terminal:resume` keeps the same PTY alive; when the window
expires, the session is terminated. Closing the panel or switching projects
unmounts the terminal components and closes their connections.

Termination stops the PTY, stops and removes the terminal container, releases
workspace state, and frees the capacity reservation. Cleanup is idempotent and
failures are counted in the terminal metrics. Project deletion and session
expiration both drive termination cleanup through the same code path. The
service also sweeps for orphaned containers after a crash or restart and
reconciles Redis reservations whose owning instance is no longer alive.

## Development image

`backend/services/terminal/Dockerfile` builds `nexpulse-terminal:dev` from a
digest-pinned `node:22.24.0-bookworm-slim` base. The image definition provisions
Node.js/TypeScript/npm/npx/corepack/pnpm/yarn, Python 3/pip/venv/pytest,
OpenJDK 17 with javac/jshell, Maven, Gradle, GCC/G++/Make/CMake/GDB, Go, Rust
with Cargo, PHP with Composer, Ruby with Gems/Bundler, .NET SDK 8, PowerShell,
git, curl, wget, zip/unzip, jq, and the common shell/text utilities. Toolchain
downloads and npm packages are pinned by build arguments. The integration
harness in `integration/docker-pty.mjs` is the source of truth for which
commands were actually executed on a given host.

The container runs as UID/GID 10001. It is not started with `--privileged`,
does not mount the Docker socket, runs with a read-only root filesystem, a
writable tmpfs for `/tmp` and `/home/nexpulse`, dropped capabilities, and
per-container CPU, memory, and process limits.

## Project files and ownership

MongoDB `File` records remain authoritative. The terminal service stores a
persistent materialized workspace at `NEXPULSE_WORKSPACE_ROOT`, defaulting to
`~/.nexpulse/workspaces/<ownerId>/<projectId>`. It is not a second project
copy: file changes are synchronized in both directions through internal
owner-scoped file-service endpoints. Revision checks detect concurrent
editor/terminal writes and prevent stale terminal content from overwriting a
newer editor save. The active `ProjectView` refreshes its Explorer and open
editor buffers after terminal changes.

Package/build trees are local-only and excluded from MongoDB synchronization at
any depth: `.git`, `.nexpulse`, `node_modules`, Python virtualenvs and caches,
`dist`, `build`, `out`, framework caches, Rust/Maven/Gradle output, and
`vendor`. SDK and package-manager caches live under `/workspace/.nexpulse` so
installs survive session restarts without inflating MongoDB. Local changes are
scanned with `NEXPULSE_WORKSPACE_MAX_FILES` (default 50,000 entries) and sent to
the file service in batches of at most 400 changes / 12 MiB, matching the
file-service sync API limits.

The project ID and host directory are resolved on the server; the browser
cannot choose a filesystem path. A missing/revoked project stops its terminal
sessions. Paths from MongoDB and the local workspace are validated before
materialization or synchronization.

`backend/start-all.mjs` builds the Linux terminal image before launching
services. Docker Desktop (Linux containers) is required; the terminal service
does not fall back to an unrestricted host shell.

See [TERMINAL_FRONTEND_INTEGRATION.md](./TERMINAL_FRONTEND_INTEGRATION.md),
[TERMINAL_API_AND_SOCKET_PROTOCOL.md](./TERMINAL_API_AND_SOCKET_PROTOCOL.md),
and [TERMINAL_SECURITY.md](./TERMINAL_SECURITY.md) for implementation and
security details.
