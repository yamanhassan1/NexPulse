# NexPulse Mobile

Standalone React Native (Expo Managed, TypeScript) companion IDE for **NexPulse**, connecting directly to the existing NexPulse API Gateway (`:8000`), File Revision Sync service, AI Engine (SSE streaming + proposals), and Docker-isolated Terminal Service (`Socket.IO /socket.io`).

> Strict isolation: All mobile source code, assets, and dependencies live in `mobile/`. The Expo project is extended in place; no second app exists.

## Architecture

- **Framework**: Expo SDK 53 (`react-native` 0.79, `react` 19) with strict TypeScript.
- **Navigation**: `@react-navigation/native-stack` + `@react-navigation/bottom-tabs` (`Home`, `Projects`, `AI`, `Activity`, `Profile`, plus `ProjectWorkspace`, `FileExplorer`, `CodeEditor`, `Preview`, `Terminal`).
- **Authentication & Storage**: Exchanges Firebase Identity Toolkit `idToken` at `POST /api/auth/login` for a Redis-backed `session` cookie stored in `expo-secure-store` (never `AsyncStorage`). All API requests attach `Cookie: session=<uuid>` and handle `401` session expiration cleanly. Email verification, password reset, and Google sign-in (via `expo-auth-session` → `accounts:signInWithIdp`) follow the web flow.
- **Revision-Safe File Editing**: `CodeEditorScreen` tracks `sourceRevision` from `GET /api/file/:id` and sends `baseRevision` on `PATCH /api/file/update/:id`, surfacing `409` conflict resolution (Reload Server vs. Force Overwrite).
- **Editor Features**: Syntax highlighting, line numbers, tabs/open-file switcher with dirty markers, find/replace, go-to-line, undo/redo, smart indent/bracket pairing, comment toggle, duplicate line, select-all/copy/paste, font-size preference, and full theme synchronisation.
- **AI Assistant**: Supports `ask`, `build`, and `agent` modes with web-identical auto detection, dynamic model list (`GET /api/ai/models`), searchable/filterable model selector, conversation history (paginated, rename, delete), `XMLHttpRequest` incremental SSE streaming (`POST /api/ai/chat`), stop/retry controls, usage display, tool activity, and `approve` / `reject` / `rollback` proposal workflows with per-file diffs.
- **Docker Terminal**: Connects via `socket.io-client` to `/socket.io` with `terminal:init`, bounded output buffer, ANSI stripping, command history, quick-key toolbar, status indicators, reconnect, and terminate.
- **Live Preview**: `react-native-webview` renders the project's entry HTML with inlined local CSS/JS, live dirty buffers, and a console/error bridge.
- **Theme Parity**: All 14 web themes (including Cursor Dark, Deep Ocean, Nord, Dracula, Catppuccin, Solarized Light) are projected onto the native palette and editor syntax colours, with a searchable theme picker, favorites, and follow-system mode.
- **Templates**: The web boilerplate catalogue (`frontend/src/utils/boilerplates.js`) is copied verbatim to `utils/templates.js` and rendered natively.
- **File Explorer**: Tree navigation, create/rename/delete with undo (batch restore), move/copy with destination picker, project-wide search, import (text files), export (JSON), and new-from-template.

## Directory Structure

```text
mobile/
├── app.json
├── eslint.config.mjs
├── index.ts
├── package.json
├── tsconfig.json
├── .env.example
└── src/
    ├── __tests__/
    ├── app/App.tsx
    ├── components/
    ├── constants/config.ts
    ├── contexts/
    ├── navigation/AppNavigator.tsx
    ├── screens/
    ├── services/
    ├── theme/tokens.ts
    ├── theme/themes.ts
    ├── types/api.ts
    └── utils/
```

## Setup & Commands

1. Configure environment variables:

```bash
cd mobile
cp .env.example .env
```

Set `EXPO_PUBLIC_FIREBASE_API_KEY` (and optionally `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_TERMINAL_URL`). For Google sign-in also set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` plus the iOS/Android IDs for standalone builds. Native builds use Google's reversed-client-ID redirect (`com.googleusercontent.apps.<id>:/oauthredirect`), so no extra redirect URI needs to be registered; the Android reversed scheme must be listed in `app.json` → `android.scheme` (iOS registers it automatically from `GoogleService-Info.plist`).

`mobile/google-services.json` (Firebase Android config, project `nexpulse-3a2c3`) is wired through `app.json` → `android.googleServicesFile`, and the Android package is **`com.nexpulse.app`** to match it. `mobile/google-services.json`, `mobile/GoogleService-Info.plist`, and signing material (`*.jks`, `*.keystore`, `credentials.json`) are **git-ignored** — download them from the Firebase console per machine, or provide them as EAS secrets/env vars (`GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICE_INFO_PLIST`) in CI. The Android config only ships a web OAuth client (`client_type: 3`); native Android Google sign-in additionally needs an Android OAuth client created in Firebase with your signing SHA-1:

```bash
# Debug keystore fingerprint (Windows)
keytool -list -v -keystore "%USERPROFILE%\.android\debug.keystore" -alias androiddebugkey -storepass android -keypass android
# Or, for EAS-managed credentials
eas credentials   # Android → Keystore → SHA-1 fingerprint
```

Both native client IDs are now set in `.env` (`EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` and `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`), alongside the web client ID. Because Android needs Google's reversed-client-ID redirect to return to the app, the Android reversed scheme is registered in `app.json` under `android.scheme`; if the Android client ID ever changes, update that entry too. `mobile/google-services.json` can optionally be re-downloaded after adding the SHA-1 so it includes the Android OAuth client, but the current REST-based auth does not depend on it.

Google sign-in requires a development build (`npx expo run:android` / `npx expo run:ios` or an EAS dev build); Expo Go cannot use custom OAuth client IDs. If Google rejects the Android custom-scheme redirect (`invalid_request`), migrate Android to the native Credential Manager library (`@react-native-google-signin/google-signin`) and keep the same `accounts:signInWithIdp` exchange.

`mobile/GoogleService-Info.plist` (Firebase iOS config) is wired through `app.json` → `ios.googleServicesFile`, and the iOS bundle identifier is **`com.nexpulse.app`** to match its `BUNDLE_ID`. Expo's iOS config plugin adds the plist to the Xcode project and registers the `REVERSED_CLIENT_ID` URL scheme automatically. The iOS client ID is already set in `.env`; no SHA-1 or extra Firebase console step is needed for iOS. Test with `npx expo run:ios` or an EAS development build.

2. Install dependencies and run checks:

```bash
npm install
npm run typecheck
npm run lint
npm test
```

3. Start the app:

```bash
npm start          # Expo Dev Server
npm run android    # Android Emulator
npm run ios        # iOS Simulator (macOS)
```

## Networking: Emulator vs. Physical Device

Remember that `localhost` on a phone refers to the phone itself, not your development machine. URL resolution lives in `src/utils/apiUrl.ts` and `src/constants/config.ts`.

| Environment | Gateway URL | Notes |
| --- | --- | --- |
| Android emulator (dev) | `http://10.0.2.2:8000` | Automatic default in development builds |
| iOS simulator (dev) | `http://localhost:8000` | Automatic default in development builds |
| Physical Android over USB (dev) | `http://127.0.0.1:8000` | Run `adb reverse tcp:8000 tcp:8000` first, then set it in **Profile → Gateway & Security** (or the sign-in gateway field) |
| Physical device over Wi-Fi (dev) | `http://<PC_LAN_IP>:8000` | Configure it in the app (no source edit); allow ports 8000 and 8081 through the Windows firewall |
| Staging / production | `https://<gateway-host>` | HTTPS only — release builds refuse cleartext URLs |

- The gateway listens on all interfaces (`:8000`), so LAN devices can reach it.
- Runtime gateway settings are stored in SecureStore. A stored override takes precedence over `EXPO_PUBLIC_API_URL`.
- The terminal Socket.IO client follows the same gateway base URL (the gateway proxies `/socket.io` to the terminal service), so no separate host is normally needed.
- **Debug APK** = development (cleartext HTTP allowed by `android/app/src/debug/AndroidManifest.xml` only).
- **Release APK** = HTTPS staging/production (no cleartext exception). Never put a development `http://` URL in a release build.

## Design System

The mobile UI is driven by the same palette as the web app (`src/theme/themes.ts` mirrors the web registry) plus shared tokens in `src/theme/tokens.ts`:

- **Typography:** Inter for UI text, JetBrains Mono for code and terminals; `TYPOGRAPHY` defines the hierarchy (28 px display titles → 11 px meta).
- **Spacing / radius:** `SPACING` (4–32 dp) and `RADIUS` (6/8/12/16/pill) keep padding and corners consistent.
- **Icons:** one Lucide vocabulary through `src/components/icons.tsx`; never mix icon families.
- **Touch targets:** interactive controls use `TOUCH_TARGET` (44 dp) or larger hit slops.
- **Surfaces:** theme `bg`, `surface`, `surfaceSubtle`, `border` and `accent`/`accentMuted` only; no ad-hoc colours outside the registry.
- **Shared components:** `ScreenHeader`, `BottomWorkspaceNavigation`, `KeyboardAwareComposer`, `EmptyState`, `PrimaryButton`, `NexPulseLogo`.
- **States:** every screen/report implements loading, empty and error states; status is never conveyed by colour alone (icons/labels accompany it).
- **Accessibility:** icon-only controls carry `accessibilityLabel`s and roles; the editor and terminal keep native text-editing semantics.

## Testing

`npm test` runs Node's test runner over `src/**/*.test.ts` (pure modules only — Expo native modules cannot be imported there). Coverage includes session parsing, URL normalisation, language detection, ANSI stripping, editor smart-edit behaviour, preview HTML generation and bridge validation, SSE frame parsing, AI mode detection parity, the 14-theme registry, palette projection and contrast floors, and AI editor-context validation/redaction.

## Known Limitations

- The editor is a native monospace `TextInput` with a synchronised line-number gutter rather than an embedded CodeMirror/Monaco surface; there is no IntelliSense, multi-cursor, minimap, or inline AI completion.
- The file importer reads text files only; binary assets and ZIP archives are not supported. Export produces a JSON project bundle shared through the OS share sheet.
- Billing/wallet UI is unavailable until the backend exposes billing endpoints; the app shows backend entitlement errors rather than simulating purchases.
- Mobile has no Git integration because the web client has none.
- Real Firebase credentials (`EXPO_PUBLIC_FIREBASE_API_KEY`), optional Google OAuth client IDs, and a running NexPulse backend stack (MongoDB, Redis, Gateway, Auth, Project, File, AI, Terminal) are required for end-to-end device testing.

See `docs/MOBILE_WEB_FEATURE_PARITY.md` for the full parity matrix and remaining work.
