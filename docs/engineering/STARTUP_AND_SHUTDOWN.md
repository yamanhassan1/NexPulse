# Startup and Shutdown

## Starting the local backend

Ensure MongoDB, Redis, Firebase service configuration, the required AI provider
configuration, and a Linux Docker runtime are available. Start the stack from
the repository root:

```powershell
node backend\start-all.mjs
```

The orchestrator builds the terminal image, starts the five backend services
concurrently, waits for their `/ready` endpoints, then starts the gateway. A
successful startup is not announced until the gateway is ready. Services that
fail to become ready cause already-started children to be shut down and the
orchestrator to exit with a non-zero code.

Services can be marked optional in the orchestrator configuration; an optional
service that fails readiness is cleaned up without failing startup, while a
required service fails fast and exits with a non-zero code.

The image name can be changed with `NEXPULSE_TERMINAL_IMAGE`. Slow or filtered
networks can select a Debian mirror for the image build with
`NEXPULSE_APT_MIRROR=mirrors.tuna.tsinghua.edu.cn` (or another mirror); package
versions are unchanged because only the transport host changes. Lifecycle
configuration is documented in [SERVICE_LIFECYCLE.md](./SERVICE_LIFECYCLE.md).
Terminal limits and production network policy are documented in
[TERMINAL_GOVERNANCE.md](./TERMINAL_GOVERNANCE.md).
The orchestrator reads its configuration from its environment; service-specific
secrets remain in each service's protected environment configuration.

## Shutdown behavior

Use Ctrl+C for normal development shutdown. The orchestrator stops accepting
new work at the gateway first, then signals the backend services. Services close
their HTTP servers and release their database, Redis, terminal, and workspace
resources through the shared graceful-shutdown helper.

- POSIX child processes receive `SIGTERM`.
- Windows child processes are started in their own process group and receive
  `SIGBREAK`.
- The orchestrator waits up to `NEXPULSE_SHUTDOWN_GRACE_MS`; any child that
  remains alive is forcefully terminated by its exact PID. Windows cleanup
  targets the process tree rooted at that PID.
- Repeated shutdown requests share one cleanup operation.
- Intentional shutdown exits with code `0`; startup failure, fatal process
  errors, or exhausted runtime restarts exit non-zero.

## Runtime restart behavior

After a service reaches readiness, an unexpected exit or repeated readiness
failure triggers a bounded restart policy. The default allows three attempts,
uses capped exponential backoff with jitter, and resets the attempt count after
one minute of stable readiness. Exhaustion stops the complete local stack
instead of leaving a partially available development environment running.

## Troubleshooting

1. Check the service's `/health` and `/ready` responses.
2. Verify MongoDB and Redis readiness for the services that require them.
3. For terminal readiness, check Docker Desktop's Linux runtime and confirm the
   configured image is available.
4. Inspect the orchestrator's service-prefixed output and the reported service
   name; do not print `.env` values or credentials when collecting diagnostics.
5. If a port is already in use, stop only the intended conflicting process or
   configure the service's supported port before restarting.

The orchestrator does not clean or stop unrelated Docker containers.

The lifecycle suite includes a real-process shutdown test that starts a Node
parent and a grandchild process, ignores graceful termination, then verifies
forced shutdown terminates both. POSIX uses the detached process group; Windows
uses targeted process-tree cleanup.
