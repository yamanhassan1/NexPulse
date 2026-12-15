# NexPulse Mobile Architecture

## Isolation & Monorepo Boundary

`mobile/` is a standalone Expo Managed TypeScript application completely isolated from `frontend/` (web) and `backend/` (microservices). It reuses the existing API Gateway (`:8000`) and microservices (`auth`, `project`, `file`, `ai`, `terminal`) without duplicating backend logic or weakening authentication.

## Authentication & Secure Storage

- Email/password sign-in, sign-up, and password reset use the Firebase Identity Toolkit REST API (`EXPO_PUBLIC_FIREBASE_API_KEY`) to obtain a Firebase ID token, then exchange it at `POST /api/auth/login` (`{ token }`).
- The backend `session=<uuid>` cookie returned in `Set-Cookie` is stored in **`expo-secure-store`** (never `AsyncStorage`) and attached as `Cookie: session=<uuid>` on all HTTP and Socket.IO requests.
- `GET /api/me` restores sessions on launch; `POST /api/auth/logout` invalidates the Redis session and clears SecureStore.

## Navigation Hierarchy

- **Splash**: Branded launch screen + automatic session restoration (`GET /api/me`), never blocking on network failure.
- **AuthStack** (unauthenticated): `SignIn` (includes Sign In, Create Account, Forgot Password).
- **MainTabs** (authenticated, safe-area aware):
  1. `Home` — Developer overview, quick actions, recent projects, stats.
  2. `Projects` — Search, filter, sort, create/delete projects, open workspace.
  3. `AI` — Project-scoped AI Assistant (`Ask`, `Build`, `Agent`) with SSE streaming, model picker, code blocks, and proposal approval/rejection/rollback.
  4. `Activity` — Live timeline of project/file/AI/terminal events derived from backend data.
  5. `Profile` — Account info, theme switcher (Dark/Light/System), Gateway URL diagnostics, Logout.
- **Workspace Stack** (pushed from Home/Projects):
  - `ProjectWorkspace` -> `FileExplorer` -> `CodeEditor` (syntax-aware, line numbers, find/replace, revision-safe `baseRevision` save + `409` conflict resolution) -> `Terminal` (Socket.IO `/socket.io` -> Docker sandbox PTY).
