# NexPulse

NexPulse is a cross-platform AI development environment with a React/Vite Web
IDE and an Expo/React Native Android app. Users sign in, manage projects, edit
files with an AI coding assistant, run isolated terminal sessions, search and
replace across a project, and review AI-proposed file changes before applying
them.

The project is intentionally split into small services behind one gateway. That
keeps each part easy to explain and gives future features (collaboration, billing)
a clear place to live. Each backend package keeps its runtime code in `src/`,
and the frontend groups its app bootstrap, feature UI, and shared layers.

## What works today

- Google sign-in, plus email and password with verification, through Firebase Authentication.
- Server-side token verification using `firebase-admin`.
- Redis-backed login sessions behind an `httpOnly` cookie.
- Session restore after a page reload (`GET /api/me`), with a retry so a
  transient server error never looks like a logout.
- A protected dashboard with all-projects and starred-projects views, plus
  search across project names and descriptions.
- Create, open, rename, star/unstar, and delete projects.
- Optimistic UI updates with rollback and toast messages on failure.
- A file explorer per project: create, rename, and delete files and folders,
  with Material Icon Theme folder icons.
- Copy, cut, paste and drag-and-drop between folders, plus deep-copy with
  automatic renaming.
- Import a project or drag a folder straight in from the local computer,
  text files are stored as text and everything else (images, fonts, PDFs,
  archives) is stored as base64 and served back through `/api/file/:id/raw`.
- Export the project back to your computer as a `.zip`, folders and binaries
  included, from the download button in the editor top bar.
- An editor pane with syntax highlighting, an autosave-while-you-type buffer and
  `Ctrl`/`Cmd` + `S`.
- Format document (`Ctrl`/`Cmd` + `Shift` + `F`): JSON is re-serialised, brace
  languages get their indentation normalised, and indentation-sensitive files
  (Python, YAML, Markdown) are left untouched.
- Undoable deletes: files and folders are soft-deleted and can be restored from
  the toast right after the action.
- Keyboard-driven file tree (arrow keys, `Enter`, `F2`, `Delete`) with
  tree and menu ARIA roles.
- Light/dark theme with a saved preference, applied to the editor too.
- A responsive app shell: navbar, sidebar, project grid, empty/loading/error
  states, 404 page, legal pages, and an error boundary.
- An in-editor preview pane that renders the project's `index.html` together
  with its linked CSS and JS in a sandboxed iframe, with debounced reloads while
  you type.
- Source control per project: Git status, staging, commits, branches, merge with
  conflict resolution, and remotes with fetch/push/pull.
- Project-wide search and replace with filters, exclusions and stale-result
  protection.
- An AI coding assistant (Ask/Build/Agent) with streaming, model selection,
  proposals that require approval, and rollback.
- An isolated Docker terminal with multi-session support, proxied through the gateway.
- Cross-client workspace events so Web and Mobile refresh when a project changes.
- An Expo Android app with Credential Manager Google sign-in, the same theme
  registry, and a touch-first editor, terminal and AI workspace.
- A gateway that adds CORS, cookie parsing, request logging, a login rate limit,
  a cross-site request guard, and session protection in one place.

## System at a glance

```mermaid
flowchart LR
    B["Browser<br>React + Vite<br>:5173"]
    MB["Android<br>Expo React Native"]
    G["Gateway<br>Express<br>:8000"]
    A["Auth service<br>Express<br>:8001"]
    P["Project service<br>Express<br>:8002"]
    FS["File service<br>Express<br>:8003"]
    AI["AI service<br>Express<br>:8004"]
    T["Terminal service<br>Socket.IO + Docker<br>:8005"]
    F[("Firebase Auth")]
    M[("MongoDB<br>users + projects + files")]
    R[("Redis<br>sessions + cache")]

    B -->|"all API calls"| G
    G -->|"/api/auth/*"| A
    G -->|"/api/project/*<br>session checked"| P
    G -->|"/api/file/*<br>session checked"| FS
    G -->|"/api/ai/*"| AI
    G -->|"/socket.io"| T
    MB -->|"all API calls"| G
    G -->|"/api/me"| G
    A -->|"verifyIdToken"| F
    A --> M
    A --> R
    P --> M
    P --> R
    P -->|"root folder<br>create / rename / delete"| FS
    FS --> M
    B -->|"preview content<br>file reads"| FS
    G -.->|"reads sessions"| R
```

The browser only knows the gateway. The gateway decides where a request goes and
whether the user is signed in. The auth service owns identity. The project
service owns project data. The file service owns file trees and content. Redis
holds short-lived session and cache entries; MongoDB holds the permanent
records.

## Main pieces

| Part | Folder | Port | Responsibility |
| --- | --- | --- | --- |
| Frontend | `frontend/` | `5173` | React UI, routes, Redux state, API calls |
| Gateway | `backend/gateway/` | `8000` | Public entry point, CORS, cookies, auth gate, forwarding |
| Auth service | `backend/services/auth/` | `8001` | Firebase verification, user records, sessions |
| Project service | `backend/services/project/` | `8002` | Project CRUD, rename, starred list, Redis cache |
| File service | `backend/services/file/` | `8003` | File tree, file content, soft delete + restore |
| Shared code | `backend/shared/` | n/a | Redis client and HTTP error handler |
| AI service | `backend/services/ai/` | `8004` | Models, streaming chat, proposals, approval metadata |
| Terminal service | `backend/services/terminal/` | `8005` | Docker-isolated PTY sessions and workspace sync |
| Mobile app | `mobile/` | n/a | Expo Android IDE client |
| Redis | Docker or local install | `6379` | Sessions and project-list cache |
| MongoDB | Local or Atlas | n/a | Users, projects, and file metadata |
| Firebase | Google cloud | n/a | Google and email/password sign-in |

## Tech stack

- **Frontend:** React 19, Vite 8, Tailwind CSS 4, React Router 7,
  Redux Toolkit, axios, Firebase client SDK, Motion, `lucide-react`,
  `react-icons`.
- **Backend:** Node.js, Express 5, `express-http-proxy`, `dotenv`, `cors`,
  `cookie-parser`, `morgan`, `nodemon`.
- **Data:** MongoDB + Mongoose, Redis + `ioredis`.
- **Mobile:** Expo SDK 58, React Native 0.88, React 19, TypeScript, Socket.IO
  client, `react-native-svg`, Lucide icons, `expo-secure-store`.
- **Identity:** Firebase Authentication (browser) and `firebase-admin` (server).

## Quick start

You need Node.js 20.19+ (or 22.12+), MongoDB, Redis, and a Firebase project
with Google and Email/Password sign-in enabled.

```bash
# 1. Redis (Docker)
docker compose -f backend/docker-compose.yml up -d

# 2. Shared Redis client dependencies
cd backend/shared
npm install
```

Then start each program in its own terminal:

```bash
# Auth service (port 8001)
cd backend/services/auth
npm install
npm run dev
```

```bash
# Project service (port 8002)
cd backend/services/project
npm install
npm run dev
```

```bash
# File service (port 8003)
cd backend/services/file
npm install
npm run dev
```

```bash
# Gateway (port 8000)
cd backend/gateway
npm install
npm run dev
```

```bash
# Frontend (port 5173)
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` and sign in with Google.

Each program reads its own `.env` file. Copy the matching `.env.example`, fill in
the values, and place the Firebase service account key at
`backend/services/auth/serviceAccountKey.json`. The full walkthrough, including
exact environment variables and verification steps, is in
[Getting Started](./docs/getting-started.md).

## Repository layout

```text
NexPulse/
  backend/
    docker-compose.yml            Local Redis
    gateway/src/                  Public API gateway (:8000)
    services/
      auth/src/                   Identity and sessions (:8001)
      project/src/                Project data and cache (:8002)
      file/src/                   Project files (:8003)
    shared/src/                   Shared HTTP and Redis modules
  frontend/
    src/app/                      Application bootstrap and routing
    src/components/               UI grouped by responsibility
    src/{features,hooks,pages,redux,themes,utils}/
    src/config/                   Browser-side service configuration
    devtools/                     Standalone editor harness
    scripts/                      Frontend build utilities
  docs/                           Architecture, operations, and API guides
  postman/                        API workspace and request assets
  README.md
```

## Documentation

Start here:

- [Documentation home](./docs/README.md) - reading paths and the full map.

Understand the design:

- [Architecture](./docs/concepts/architecture.md)
- [Tools and libraries](./docs/concepts/tools.md)
- [Glossary](./docs/concepts/glossary.md)

Work on the backend:

- [Backend overview](./docs/backend/README.md)
- [Gateway](./docs/backend/gateway.md)
- [Auth service](./docs/backend/auth-service.md)
- [Project service](./docs/backend/project-service.md)
- [File service](./docs/backend/file-service.md)
- [API reference](./docs/backend/api-reference.md)
- [Data model](./docs/backend/data-model.md)
- [Security model](./docs/backend/security.md)
- [Redis usage](./docs/backend/redis.md)

Work on the frontend:

- [Frontend overview](./docs/frontend/README.md)
- [Routing and auth](./docs/frontend/routing-and-auth.md)
- [State management](./docs/frontend/state-management.md)
- [Components](./docs/frontend/components.md)
- [Styling and theme](./docs/frontend/styling-and-theme.md)

Work on mobile and the IDE subsystems:

- [Mobile architecture](./docs/MOBILE_ARCHITECTURE.md)
- [Source control](./docs/engineering/SOURCE_CONTROL.md)
- [Project-wide search](./docs/engineering/PROJECT_SEARCH.md)
- [Cross-platform synchronization](./docs/engineering/CROSS_PLATFORM_SYNC.md)
- [Terminal protocol](./docs/TERMINAL_API_AND_SOCKET_PROTOCOL.md)
- [Android production release](./docs/ANDROID_PRODUCTION_RELEASE.md)

Run and operate:

- [Getting started](./docs/getting-started.md)
- [Troubleshooting](./docs/guides/troubleshooting.md)
- [Deployment notes](./docs/guides/deployment.md)
- [Environment variables](./docs/reference/environment-variables.md)
- [Commands](./docs/reference/scripts.md)

Project history and direction:

- [Development log](./docs/development/README.md)
- [Roadmap and status](./docs/roadmap.md)
- [Contributing](./docs/guides/contributing.md)

## Status

The cross-platform IDE is implemented: authentication (Web Firebase, Android
Credential Manager), project management, persistent files, the Web and Mobile
editors, in-editor preview, an AI coding assistant with proposal approval and
rollback, isolated Docker terminals, project-wide search/replace, Git source
control and workspace synchronization.

Production Android distribution is still blocked: the release APK is
debug-signed and needs a production keystore, an HTTPS gateway URL and
registered OAuth fingerprints. See the
[Android production release](./docs/ANDROID_PRODUCTION_RELEASE.md) checklist and
the [RC1 readiness report](./releases/RC1_RELEASE_READINESS.md). The
[roadmap](./docs/roadmap.md) tracks everything else.

Tests run with Node's built-in runner - no extra dependencies:

```bash
cd frontend
npm test
```

## Important security rules

- `.env` files and `serviceAccountKey.json` are git-ignored. Never commit them.
- The browser never talks directly to the auth or project service.
- The project service trusts the `x-user-id` header, so it must stay private.
- `VITE_*` variables are public. Never put a server secret in the frontend.

---

The documentation is written in plain English and explains not only what the
code does, but why it is built this way. If a term feels like jargon, check the
[glossary](./docs/concepts/glossary.md).