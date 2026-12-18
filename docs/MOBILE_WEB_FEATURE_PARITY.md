# Mobile ↔ Web Feature Parity

This document tracks how the Expo app in `mobile/` matches the NexPulse web client in
`frontend/`. The web client (and the gateway/backend behind it) is the source of truth:
the mobile app speaks the same API Gateway contracts, uses the same Firebase accounts
and Redis sessions, renders the same design tokens and all 14 web themes, and never
talks to an internal microservice directly.

Status legend:

| Status | Meaning |
| --- | --- |
| ✅ Complete | Behaviour and contract match the web app |
| 🟡 Partial | Present and useful, but a web-only affordance is missing or adapted |
| ⚪ N/A | Web has no such feature; mobile intentionally does not invent it |
| 🔒 Blocked | Backend/API or credentials do not exist yet |

Last verified: 2026-12-16 (`npm run typecheck`, `npm run lint`, `npm test` in `mobile/`).

---

## 1. Architecture and shared contracts

| Concern | Implementation | Status |
| --- | --- | --- |
| Transport | `mobile/src/services/apiClient.ts` — single gateway client, cookie session, `ApiError`, cancellation, `json`/`text` responses | ✅ |
| Gateway URL | `EXPO_PUBLIC_API_URL` + per-device override stored in SecureStore, hydrated on boot | ✅ |
| Auth | Firebase Identity Toolkit → `POST /api/auth/login` → Redis `session` cookie in `expo-secure-store` | ✅ |
| Shared types | `mobile/src/types/api.ts` mirrors gateway payloads (models, proposals, conversations, usage) | ✅ |
| Timeouts/retries | One idempotent retry for AI streams; no retry for mutations; errors normalised | ✅ |
| Large responses | Export is downloaded as JSON text, never parsed into React state | ✅ |
| Realtime | Terminal uses Socket.IO to the gateway; AI uses SSE over `XMLHttpRequest` | ✅ |

No mobile-only database, model catalogue, theme palette, or business rule exists. The
only duplicated artefacts are read-only copies of web utilities (see §11).

---

## 2. Authentication

Web reference: `frontend/src/pages/SignIn.jsx`, `frontend/src/config/firebase.js`.

| Capability | Web | Mobile | Status |
| --- | --- | --- | --- |
| Email + password sign-in | Firebase client SDK | Identity Toolkit REST (`accounts:signInWithPassword`) | ✅ |
| Email verification gate | Signs out unverified users, offers "verify then continue" | Checks `emailVerified` via `accounts:lookup`, re-sends link, blocks session | ✅ |
| Sign-up | Creates account, sets display name, sends verification, signs out | Same sequence over REST; no session until verified | ✅ |
| Resend verification | Yes | Yes (re-authenticates then `accounts:sendOobCode`) | ✅ |
| Password reset | Yes | Yes (`accounts:sendOobCode` + `PASSWORD_RESET`) | ✅ |
| Google sign-in | `signInWithPopup(GoogleAuthProvider)` | `expo-auth-session` ID token → Firebase `accounts:signInWithIdp` → gateway session | 🟡 configured, device test pending |
| Session restore | Firebase persistence + `/api/me` | SecureStore cookie + `GET /api/me`; 401 clears session | ✅ |
| Logout | `POST /api/auth/logout` | Same, plus SecureStore purge | ✅ |
| Protected screens | Router guard | `AppNavigator` shows only auth screens until `/api/me` resolves | ✅ |
| Profile sync | Yes | `GET /api/me`, name/avatar/email shown on Profile | ✅ |
| Session expiry | 401 redirect | 401 clears cookie and returns to sign-in with a message | ✅ |
| Server URL override | N/A (build-time) | Device-local gateway override for LAN/emulator testing | ✅ (mobile-only) |

Google sign-in is platform-gated: the button only starts an OAuth request when a
client ID exists for the running platform (Android/iOS need their own native client
IDs; the web build uses the web client ID). Both native client IDs are configured in
`mobile/.env`. `mobile/google-services.json` (project `nexpulse-3a2c3`) is wired via
`android.googleServicesFile`, and `mobile/GoogleService-Info.plist` via
`ios.googleServicesFile`; both the Android package and the iOS bundle identifier are
`com.nexpulse.app` to match them. Expo's iOS plugin registers the plist's
`REVERSED_CLIENT_ID` URL scheme automatically, while Android's reversed scheme is
declared in `app.json` → `android.scheme` so the OAuth redirect can reopen the app.
The request uses Google's reversed-client-ID redirect
(`com.googleusercontent.apps.<id>:/oauthredirect`), not the default bundle-id scheme.
The only unverified piece is the on-device OAuth round trip; if Google rejects the
Android custom-scheme redirect (`invalid_request`), Android must move to the native
Credential Manager library (`@react-native-google-signin/google-signin`) while keeping
the same `accounts:signInWithIdp` exchange. No token is created client-side without
the gateway exchange.

---

## 3. Projects

Web reference: `frontend/src/components/dashboard/*`, `frontend/src/pages/Dashboard.jsx`.

| Capability | Web | Mobile | Status |
| --- | --- | --- | --- |
| List projects | ✅ | ✅ | ✅ |
| Search by name/description | ✅ | ✅ | ✅ |
| Starred filter | ✅ | ✅ | ✅ |
| Create (name + description) | ✅ | ✅ | ✅ |
| Open workspace | ✅ | ✅ | ✅ |
| Rename | ✅ (card menu) | ✅ (workspace header) | ✅ |
| Delete with confirmation | ✅ | ✅ | ✅ |
| Metadata/member/time display | ✅ | ✅ (owner/updated/description) | ✅ |
| Sort | Recent only | Recent / A–Z (mobile superset) | ✅ |
| Templates at project creation | No — templates live in the explorer | Same placement | ✅ |
| Git integration | None | None | ⚪ |

All project calls go to `/api/project/*` through the gateway; the gateway injects the
owner identity, and mobile never sends a user id.

---

## 4. File explorer

Web reference: `frontend/src/components/editor/Explorer.jsx`.

| Capability | Web | Mobile | Status |
| --- | --- | --- | --- |
| Tree navigation (root folder included) | ✅ | ✅ | ✅ |
| Expand/collapse-by-folder navigation | ✅ | ✅ (folder stack + breadcrumb) | ✅ |
| Create file/folder | ✅ | ✅ | ✅ |
| Rename | ✅ | ✅ | ✅ |
| Delete (recursive) | ✅ batch delete | ✅ uses returned `batchId` | ✅ |
| Undo delete | ✅ | ✅ restore via `PATCH /api/file/restore/:batchId` | ✅ |
| Move file/folder | ✅ drag/drop | ✅ destination folder picker | ✅ |
| Copy file/folder | ✅ | ✅ destination folder picker | ✅ |
| Search/filter | ✅ | ✅ project-wide filter with relative paths | ✅ |
| Refresh | ✅ | ✅ pull-to-refresh + menu action | ✅ |
| Import files | ✅ ZIP/boilerplate | ✅ `expo-document-picker` text import via `/api/file/import` | 🟡 binary files skipped |
| Export project | ✅ ZIP | ✅ JSON export shared via `expo-sharing` | 🟡 JSON, not ZIP |
| New from template | ✅ 20+ boilerplates | ✅ identical catalogue (`utils/templates.js`) | ✅ |
| Revisions | ✅ | ✅ revision shown/passed to editor | ✅ |
| Conflict errors | ✅ | ✅ 409 handling in editor | ✅ |

The mobile importer only reads text-decodable files; the backend import contract is
unchanged, so a future binary pipeline can reuse it.

---

## 5. Code editor

Web reference: `frontend/src/components/editor/CodeEditor.jsx` (CodeMirror).

| Capability | Web | Mobile | Status |
| --- | --- | --- | --- |
| Syntax highlighting | CodeMirror + theme syntax colours | Native tokeniser using the same theme syntax palette | 🟡 |
| Line numbers | ✅ | ✅ | ✅ |
| Language detection | ✅ | ✅ (`codeUtils.detectLanguage`, explicit override wins) | ✅ |
| File name + dirty indicator | ✅ | ✅ | ✅ |
| Tabs / open-file switcher | Tabs | Open-file switcher with dirty markers, close | 🟡 |
| Find / replace | ✅ | ✅ (next/prev, replace, replace-all) | ✅ |
| Go to line | ✅ | ✅ | ✅ |
| Select all / copy / paste | ✅ | ✅ via `expo-clipboard` | ✅ |
| Undo / redo | CodeMirror history | Bounded snapshot history (60 steps) | ✅ |
| Auto-indent / bracket pairing / smart backspace | ✅ | ✅ (`editorEngine.applySmartEdit`) | ✅ |
| Comment toggle, duplicate line, bracket match | ✅ | ✅ | ✅ |
| Save + revision | ✅ | ✅ `baseRevision` on update, 409 conflict UI (reload / force) | ✅ |
| Theme sync | ✅ | ✅ all 14 themes incl. active-line/selection/line-number colours | ✅ |
| Font size | Settings | 11–20 stepper, persisted in SecureStore | ✅ |
| Keyboard awareness | Web | `KeyboardAvoidingView`, `softwareKeyboardLayoutMode: resize` | ✅ |
| IntelliSense / multi-cursor / minimap | IntelliSense (language server) | Not implemented | 🔴 |
| Inline AI completions | `frontend/src/utils/completions.js` | Not implemented | 🔴 |
| Command palette / quick open | ✅ | Open-file switcher only | 🟡 |

The editor is a native `TextInput`-based surface, so Monaco/CodeMirror parity is not
reachable without a WebView editor. Highlighting is a custom tokeniser driven by the
shared theme syntax colours; it does not do semantic analysis. Dirty buffers are
mirrored into `WorkspaceContext` so the AI screen and preview always see exactly what
the editor shows.

---

## 6. Preview

| Capability | Web | Mobile | Status |
| --- | --- | --- | --- |
| HTML/CSS/JS preview | iframe sandbox | `react-native-webview` with `about:blank` origin whitelist | ✅ |
| Entry-file detection + inlining | ✅ | ✅ (`previewBuilder`) | ✅ |
| Local CSS/JS inlining | ✅ | ✅ | ✅ |
| Console/error bridge | postMessage | `parsePreviewBridgeMessage` → issue list | ✅ |
| Unsaved editor buffers | Reads live buffers | Reads `fileDrafts` before server content | ✅ |
| Project isolation | Sandboxed iframe | WebView with no network origin + same gateway-scoped files | 🟡 |

---

## 7. AI assistant

Web reference: `frontend/src/components/editor/AiChatSidebar.jsx`,
`frontend/src/features/ai.js`, `backend/services/ai/src/controllers/ai.controller.js`.

| Capability | Web | Mobile | Status |
| --- | --- | --- | --- |
| Modes Ask / Build / Agent | ✅ | ✅ | ✅ |
| Auto mode detection | `utils/aiModeDetection.js` | Verbatim port + unit tests | ✅ |
| Manual mode override | ✅ | ✅ | ✅ |
| SSE streaming | Yes | XHR SSE parser (`utils/aiSse.ts`), keepalive frames ignored | ✅ |
| Stop generation | ✅ | ✅ abort ref closes the XHR | ✅ |
| Retry / regenerate | ✅ | ✅ one safe idempotent retry + manual retry | ✅ |
| Conversation history | ✅ | ✅ paginated switcher, new conversation | ✅ |
| Rename / delete conversation | ✅ | ✅ incl. "applied proposals" 409 message | ✅ |
| Copy message | ✅ | ✅ `expo-clipboard` | ✅ |
| Usage display | ✅ | ✅ tokens/model from `usage` event | ✅ |
| Tool activity | ✅ | ✅ ordered `tool_start` / `tool_result` / `tool_error` steps | ✅ |
| Model selector | ✅ | ✅ search, provider, All/Free/Premium/Coding/Reasoning/Favorites/Recents | ✅ |
| Locked/entitled models | Backend authoritative | Backend authoritative; entitlement errors surfaced verbatim | ✅ |
| Proposal diffs | ✅ | ✅ per-file diffs, expand/collapse | ✅ |
| Approve / reject / rollback | ✅ | ✅ including deletion confirmation and conflict reload | ✅ |
| Editor context | Project + file + selection + cursor | Same payload shape via `buildEditorContext` | ✅ |
| Dirty-buffer protection | Yes | Editor buffers are read-only context; applying a proposal never fakes a save | ✅ |
| Billing/credit gating | Placeholder upgrade text | No wallet UI; backend errors shown as-is | 🔒 |
| Inline completions | ✅ | Not implemented | 🔴 |

Mobile sends a bounded context payload, not the whole project: project id/name, the
current file id/path, the selection or cursor, and the dirty flag. Sensitive paths
(`.env*`, keys, certificates) are detected and redacted before transmission.

---

## 8. Terminal

Web reference: `frontend/src/components/editor/ProjectTerminal.jsx`.

| Capability | Web | Mobile | Status |
| --- | --- | --- | --- |
| Socket.IO transport | `/socket.io` | Same URL/path, auth cookie | ✅ |
| Create session (PTY) | ✅ | ✅ `terminal:init` with cols/rows | ✅ |
| Output stream | ✅ | ✅ bounded buffer, ANSI stripped | ✅ |
| Input | ✅ | ✅ keyboard-aware input + quick keys | ✅ |
| Status | ✅ | ✅ connecting/ready/disconnected/error/exited | ✅ |
| Reconnect | ✅ | ✅ manual reconnect + 3 attempts | ✅ |
| Terminate | ✅ | ✅ `terminal:close` | ✅ |
| Access revoked | ✅ | ✅ dedicated error state | ✅ |
| Docker isolation/limits | Backend | Backend unchanged | ✅ |
| Session list / multi-switch | Single session | Single session | 🟡 |

Mobile never starts containers itself; all container lifecycle is owned by the
Terminal Service behind the gateway.

---

## 9. Themes and design tokens

Web reference: `frontend/src/themes/themes.js`, `frontend/src/themes/themes.css`.

| Capability | Web | Mobile | Status |
| --- | --- | --- | --- |
| 14 built-in themes | ✅ | ✅ `mobile/src/theme/themes.ts` | ✅ |
| Theme ids | one-dark, dracula, github-dark-dimmed, tokyo-night-storm, night-owl, nord, catppuccin-mocha, ayu-mirage, material-palenight, deep-ocean, cursor-dark, github-light, one-light, solarized-light | identical | ✅ |
| Syntax colours | ✅ | ✅ per-theme keyword/string/comment/function/number/type/operator | ✅ |
| Follow system | ✅ | ✅ | ✅ |
| Favorites / recents | ✅ | ✅ persisted device-locally | ✅ |
| Theme picker (search/filters/preview) | ✅ | ✅ `ThemePickerModal` | ✅ |
| Tokens | CSS variables | `theme/tokens.ts` + projected palette | ✅ |
| Branding/logo | ✅ | ✅ same wordmark, accent, radii, spacing, shadows | ✅ |
| Contrast media | CSS tokens | Projected, plus contrast helper tests | ✅ |

`deep-ocean`'s secondary text is 2.80:1 against its surface in the web registry; mobile
reproduces the shared token rather than inventing a different colour, and the parity
test asserts a 2.5:1 floor for it (all other themes pass 3:1+ and 4.5:1 body text).

---

## 10. Settings and preferences

| Setting | Scope | Web | Mobile | Status |
| --- | --- | --- | --- | --- |
| Theme / mode / favorites / recents | Device | localStorage | SecureStore | ✅ |
| Editor font size | Device | localStorage | SecureStore, clamped 11–20 | ✅ |
| Default AI mode | Device | localStorage | SecureStore | ✅ |
| Default AI model | Device | localStorage | SecureStore | ✅ |
| Gateway URL override | Device | build-time | SecureStore | ✅ |
| Account info + logout | Account | API | API | ✅ |
| Notification preferences | — | None | Not invented | ⚪ |
| Account-wide settings sync | Account | API (none) | None | ⚪ |

No account-wide preference endpoint exists on the backend, so nothing is synced or
duplicated; device preferences are explicitly local.

---

## 11. Shared code copied from the web app

These files are read-only ports, kept 1:1 with their web originals so behaviour cannot
drift:

| Mobile file | Web original | Purpose |
| --- | --- | --- |
| `mobile/src/utils/aiModeDetection.ts` | `frontend/src/utils/aiModeDetection.js` | Ask/Build/Agent heuristics |
| `mobile/src/theme/themes.ts` | `frontend/src/themes/themes.js` | 14 themes + token projection |
| `mobile/src/utils/templates.js` | `frontend/src/utils/boilerplates.js` | Template catalogue and file builders |
| `mobile/src/utils/editorEngine.ts` | `frontend/src/utils/editorCommands.js` | Smart edit behaviours |
| `mobile/src/utils/previewBuilder.ts` | `frontend/src/utils/*` preview logic | Preview HTML builder |
| `mobile/src/utils/codeUtils.ts` | `frontend/src/utils/highlight.js` | Language detection |
| `mobile/src/utils/editorContext.ts` | `frontend/src/utils/aiContext.js` | AI editor context + redaction |

`mobile/src/utils/templates.js` is JavaScript (not TypeScript) and is type-checked with
`allowJs`/`checkJs: false`; its public functions are typed at the call site.

---

## 12. Cross-platform synchronisation

| Data | Mechanism | Conflict rule |
| --- | --- | --- |
| Projects | Gateway CRUD; refresh on focus/pull | Server authoritative |
| Files | `baseRevision` on every save | 409 → reload or explicit overwrite |
| AI conversations | Server-persisted; mobile reloads on open | Server authoritative |
| AI proposals | Server status machine (pending/applied/rolled back) | Approve/reject/rollback validated server-side |
| Preferences | Device-local only | N/A |
| Entitlements/balance | `/api/ai/*` responses | Server authoritative |
| Terminal | Ephemeral container per session | Backend lifecycle |

Mobile holds no offline queue for mutating data: it surfaces errors and asks the user
to retry, which keeps the server authoritative and avoids silent divergence.

---

## 13. Billing

| Capability | Backend | Web | Mobile | Status |
| --- | --- | --- | --- | --- |
| Plans/subscription API | Missing | Placeholder upgrade strings only | Unavailable state | 🔒 |
| NAC wallet / reservations | Internal billing foundation only | None | None | 🔒 |
| Purchased credits / payment | Missing provider | None | None | 🔒 |
| Locked-model upgrade path | Entitlement errors only | "Upgrade" text | Backend error shown | 🟡 |

Mobile does not simulate payments, balances, or purchases. If the backend later exposes
the billing routes, the mobile client can consume them through `apiClient` without
changes to the parity contract.

---

## 14. Git

The web app has no Git integration (no UI, no gateway routes), so mobile intentionally
omits it. File revisions and proposal rollback are the supported history mechanism.

---

## 15. Functional testing

| Suite | Count | Scope |
| --- | --- | --- |
| `mobileCore.test.ts` | 11 | Session cookie parsing, URL normalisation, language detection, ANSI stripping, editor engine, preview builder |
| `parity.test.ts` | 10 | SSE frame parsing/splitting, turn ids, mode detection vs web, 14-theme registry, palette projection, contrast floors, editor context validation/redaction |
| Total | 21 | All passing |

Static checks: `npm run typecheck` passes; `npm run lint` reports 0 errors and 14
pre-existing `no-explicit-any` warnings in navigation/screen route typings.

### Runtime verification

| Platform | Status |
| --- | --- |
| Android emulator/device | Not run in this environment (no emulator attached) |
| iOS simulator/device | Not run (no macOS/Expo tooling available) |
| Expo web bundling | Not run |
| Manual sign-in / AI stream / terminal | Requires running gateway + Docker |

These runtime checks are explicitly unverified; everything above is verified by
TypeScript, ESLint, and unit tests only. Web verification remains 160/161 unit tests,
with the single pre-existing `deep-ocean` contrast failure matching the mobile note in
§9.

---

## 16. Remaining work

1. **Google OAuth device verification**: both native client IDs and both Firebase config
   files are wired (`mobile/google-services.json` and `mobile/GoogleService-Info.plist`
   are git-ignored, so provide them locally or via EAS env vars on each machine); verify
   the Google sign-in round trip on both platforms in development builds
   (`npx expo run:android` / `run:ios`). Expo Go cannot use custom OAuth client IDs.
2. **Editor depth**: inline AI completions (`completions.js`), multi-cursor, minimap,
   semantic highlighting or a WebView-based CodeMirror surface if true parity is needed.
3. **Binary import/export**: ZIP upload/download instead of text import and JSON export.
4. **Terminal sessions**: optional session list/multi-switch if the Terminal Service
   exposes it.
5. **Billing UI**: only after gateway billing routes and a payment provider exist.
6. **Runtime verification**: run on a physical Android device, an emulator, and TestFlight
   when tooling is available.
7. **E2E tests**: Detox/Maestro flows for sign-in, project creation, file edit conflict,
   AI proposal approval, and terminal reconnect.

## RC1 parity delta (latest state)

Closed on Mobile since the matrix above was written:

- Google sign-in on Android now uses **Credential Manager** (no browser custom URI
  scheme); iOS and web keep the existing `expo-auth-session` flow.
- Environment-aware gateway URL resolution (runtime override, emulator/USB/LAN defaults,
  HTTPS-only release) with no hardcoded host.
- **Source Control** screen: status, staging, commit, history, branches, merge/conflict
  resolution, remotes and fetch/pull/push.
- **Project search** screen with replace.
- Persisted editor settings (line numbers, active line, bracket matching, word wrap,
  tab size), file-type icons, workspace switch bar, diagnostics navigation.
- AI context chip, quick actions, insert-into-editor and proposal review.
- Multiple terminal sessions and keyboard-aware composers.
- Cross-client workspace event subscription.

Still Mobile-limited:

- No inline AI completions, minimap, code folding or LSP symbol navigation.
- No binary/ZIP import-export.
- No tabbed terminal session selector (sessions run as independent screens).
- No billing UI (no backend billing routes).
