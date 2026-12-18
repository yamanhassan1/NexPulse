# Cross-Platform Workspace Synchronization

How the Web and Mobile clients learn that a project changed, and what each
client does with that information.

## Architecture

```mermaid
flowchart LR
    W["File service<br>write succeeds"] -->|"publish"| R[("Redis<br>nexpulse:project-events")]
    R -->|"subscribe"| T["Terminal service<br>Socket.IO hub :8005"]
    T -->|"project:event"| M["Mobile<br>WorkspaceContext"]
    T -->|"project:event"| WEB["Web<br>useProjectEvents"]
    M -->|"refresh via HTTPS API"| G["Gateway :8000"]
    WEB -->|"refresh via HTTPS API"| G
```

The event is a **hint**, never a data payload. Clients always re-read through the
authenticated gateway, so a forged or duplicated event cannot leak content.

## Event shape

```json
{ "projectId": "24-hex id", "type": "file:changed", "at": "ISO timestamp" }
```

Published by a cross-cutting hook in the file service after any successful
mutating request that carries a project id (file create/update/delete/move/
import/restore, Git operations, search replace). Events carry identifiers only -
never file content, tokens or user secrets.

## Subscription and authorization

- The client opens a Socket.IO connection (the same `/socket.io` path the
  terminal uses, proxied by the gateway).
- `project:subscribe (projectId, ack)` - the terminal service re-checks project
  access for the authenticated socket user against the project service before
  joining `project:<projectId>`. The ack reports `{subscribed:true}` or
  `{subscribed:false, reason}`.
- `project:unsubscribe (projectId)` leaves the room.
- Sockets only receive events for projects they joined.

## Client behavior

**Mobile (`WorkspaceContext`)**
- While a project is active, holds a project-event socket and exposes
  `projectEvent` / `projectEventVersion`.
- File explorer refreshes its tree on every event.
- An open editor re-fetches the file's server revision:
  - clean buffer + newer revision → reload;
  - dirty buffer → warning only ("changed on another device"), never overwritten.

**Web (`useProjectEvents` / `ProjectView`)**
- Subscribes for the open project and refreshes the file tree on events.
- The Source Control panel refreshes Git status on events.

## Reliability properties

- Events are idempotent hints: duplicate delivery only causes an extra refresh.
- Reconnection is handled by the Socket.IO client (`reconnectionAttempts: 5`).
- No offline queue: a client that was disconnected simply refreshes when it next
  loads data, so it converges on current state.
- The socket is torn down when the active project changes or the screen unmounts.

## Validation status

- Backend publication verified: a real file create/delete produced events on
  `nexpulse:project-events`.
- Unit tests cover event parsing and room naming; the terminal auth middleware
  covers socket identity.
- **Two-client live verification is NOT done.** It requires a second
  authenticated client. Manual procedure:
  1. Sign in on Web and Mobile to the same account and open the same project.
  2. Edit a file in Web → the Mobile tree refreshes and a clean editor reloads.
  3. Edit in Mobile with unsaved changes, change the same file in Web → Mobile
     must show the conflict warning and keep its edits.
  4. Create and delete a file → both trees converge.
  5. Toggle Wi-Fi on one client → reconnect → state converges.

## Limitations

- No per-file event granularity (clients re-fetch to determine what changed).
- No collaborative editing (no CRDT/OT); conflicts are surfaced, not merged.
- Preferences are device-local by design and are not synchronized.
