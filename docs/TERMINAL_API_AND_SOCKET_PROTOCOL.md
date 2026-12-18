# Terminal API and Socket Protocol

## Connection

The browser connects to the API gateway URL selected in this order:

1. `VITE_TERMINAL_URL`
2. `VITE_SERVER_URL`
3. The current page origin

The Socket.IO path is `/socket.io`. In the standard local setup, the gateway
listens on port 8000 and proxies to the terminal service on port 8005. The
terminal service is not a browser-facing endpoint.

The gateway validates the `session` cookie against Redis for both polling
requests and WebSocket upgrades, checks the configured origin, and forwards
the authenticated user ID to the terminal service. The terminal service also
validates its internal gateway headers or the session cookie.

## Events

| Direction | Event | Payload | Behavior |
| --- | --- | --- | --- |
| Client to server | `terminal:init` | `{ projectId, cols, rows, shell? }` | Validates IDs and `shell` (`bash`/`zsh`/`sh`, default `bash`), verifies project ownership, synchronizes the workspace, and starts a sandboxed PTY for this socket. |
| Client to server | `terminal:resume` | `(ack)` | Recovers this socket's session when it is still inside the reconnect grace window. The ack is `{ resumed: true }` or `{ resumed: false }`. |
| Server to client | `terminal:ready` | `{ cols, rows, cwd, shell, resumed? }` | Indicates that the container shell has started or resumed; `cwd` is the project root inside the container (`/workspace` on first start). |
| Client to server | `terminal:write` | A string up to 64 KiB | Writes user input to the PTY associated with this socket. Oversized or non-string frames are ignored. |
| Server to client | `terminal:data` | A string | Streams PTY output for xterm.js to render. |
| Client to server | `terminal:resize` | `(cols, rows)` | Resizes this socket's PTY. Values are bounded before reaching the PTY. |
| Client to server | `terminal:close` | `(ack?)` | Stops this socket's PTY/container and releases its reservation. |
| Server to client | `terminal:error` | `{ message, status?, scope?, retryAfterSec? }` | Reports an initialization, capacity, rate-limit, or session error. |
| Server to client | `terminal:exit` | `{ exitCode, reason?, idleTimeoutMs?, maxSessionDurationMs? }` | Reports that the PTY process exited or that the service enforced an idle/max-duration limit. |
| Server to client | `terminal:files-changed` | `[{ operation, fileId, relPath, name }]` | Refreshes the project tree and any open editor buffer after terminal writes reach the file service. |
| Server to client | `terminal:sync-warning` | `{ message, path? }` | Reports a synchronization outage, quota limit, or concurrent edit that was not overwritten. |
| Server to client | `terminal:idle-warning` | `{ idleTimeoutMs }` | Warns that the shell will close after the configured idle period. |
| Server to client | `terminal:access-revoked` | `{ message }` | Stops the terminal after its project workspace is no longer authorized. |

`terminal:exit` is machine-readable in addition to the shell-exit line written
to the PTY. `reason` can be `idle`, `max-duration`, or omitted for a normal
shell exit. The frontend stops accepting input and shows an exited status.

There is no separate HTTP terminal-session creation endpoint. `terminal:init`
is the creation operation. There is no client-supplied session ID or
join-existing-session operation.

Disconnecting the Socket.IO connection arms the terminal reconnection grace
period. While the grace window is open, `terminal:resume` keeps the same PTY
and container alive; once the window expires, the service treats the session as
abandoned, kills the PTY, and removes the container.

## Authorization

The client does not send an internal secret. The gateway derives the user
identity from the cookie-backed Redis session and forwards it internally.
Project authorization is verified by the project service and again by
file-service workspace operations scoped to both project ID and owner. The
terminal service binds each PTY/container to the authenticated user and project
used at initialization. The file-service manifest and sync operations use
revision tokens so stale terminal writes cannot overwrite concurrent editor
updates.

## RC1 additions

### Workspace event channel

Clients may subscribe to project change notifications on the same Socket.IO
connection used for the terminal:

- `project:subscribe` `(projectId, ack)` - the server verifies project access for the
  authenticated socket user before joining `project:<projectId>`; the ack receives
  `{subscribed: true}` or `{subscribed: false, reason}`.
- `project:unsubscribe` `(projectId)`.
- `project:event` `{projectId, type, at}` - identifier-only notification published by
  the file service on Redis `nexpulse:project-events` after successful writes.
  Clients refresh through authenticated HTTP; payloads never contain file content.

### Client contracts

- `terminal:write` takes a **string** payload (the server also tolerates `{data}`);
  frames over 64 KB are rejected.
- `terminal:close` accepts an optional payload object (`{sessionId}`) and/or an ack
  callback; the server never assumes the first argument is a function.

### Origin handling

The gateway validates the WebSocket `Origin` (same-origin or allowlisted) and strips
it before proxying to the internal terminal service, which is not a browser-facing
origin boundary.
