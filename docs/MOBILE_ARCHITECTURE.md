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

## RC1 update

- **Android Google auth:** Credential Manager via `react-native-nitro-google-signin`
  (Web OAuth client as the server client ID); iOS and web keep `expo-auth-session`.
  Sign-out clears Credential Manager state.
- **Gateway URL resolution:** `src/utils/apiUrl.ts` + `src/constants/config.ts` -
  stored override first, then `EXPO_PUBLIC_API_URL`; development defaults are
  `http://10.0.2.2:8000` (emulator) or `http://localhost:8000`; release builds refuse
  cleartext URLs. USB/LAN addresses are configured in-app (`Profile -> Gateway`).
- **Workspace screens:** `SourceControl` (status, staging, commits, branches,
  merge/conflicts, remotes), `ProjectSearch` (project-wide search/replace), an editor
  workspace bar (Files/Editor/Terminal/AI), editor settings (line numbers, active line,
  bracket matching, word wrap, tab size) and multiple terminal sessions.
- **AI:** selection/file context chip, quick actions (Explain/Refactor/Fix/Tests/Docs/
  Optimize), insert code into the editor, proposal review/approval/rollback.
- **Synchronization:** `WorkspaceContext` subscribes to project events
  (`project:subscribe` over Socket.IO) and refreshes the file tree; a clean editor
  reloads on remote changes while a dirty editor only shows a conflict warning.
- **Keyboard:** `KeyboardAwareComposer` uses `padding` because the app runs
  edge-to-edge; terminal, editor and AI inputs stay above the Android keyboard.
