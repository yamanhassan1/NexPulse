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

Set `EXPO_PUBLIC_FIREBASE_API_KEY` (and optionally `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_TERMINAL_URL`). For Google sign-in also set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (and the iOS/Android IDs for standalone builds) and register the Expo redirect URI with the OAuth client.

`mobile/google-services.json` (Firebase Android config, project `nexpulse-3a2c3`) is wired through `app.json` → `android.googleServicesFile`, and the Android package is **`com.nexpulse.app`** to match it. The file only ships a web OAuth client (`client_type: 3`); native Android Google sign-in additionally needs an Android OAuth client created in Firebase with your signing SHA-1:

```bash
# Debug keystore fingerprint (Windows)
keytool -list -v -keystore "%USERPROFILE%\.android\debug.keystore" -alias androiddebugkey -storepass android -keypass android
# Or, for EAS-managed credentials
eas credentials   # Android → Keystore → SHA-1 fingerprint
```

Add that SHA-1 to the Firebase Android app, re-download `google-services.json`, then set `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`. Google sign-in requires a development build (`npx expo run:android` or an EAS dev build); Expo Go cannot use custom OAuth client IDs.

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

Remember that `localhost` on a phone refers to the phone itself, not your development machine.

- **Android Emulator**: Uses `http://10.0.2.2:8000` automatically by default.
- **iOS Simulator**: Uses `http://localhost:8000` automatically by default.
- **Physical Android Device (USB)**: Run `adb reverse tcp:8000 tcp:8000` and set the Gateway URL in **Profile → Gateway & Security** (or `.env`) to `http://localhost:8000`.
- **Physical Device (Wi-Fi LAN)**: Set `EXPO_PUBLIC_API_URL=http://<YOUR_LAN_IP>:8000` in `mobile/.env` or update it live in **Profile → Gateway & Security**.

## Testing

`npm test` runs Node's test runner over `src/**/*.test.ts` (pure modules only — Expo native modules cannot be imported there). Coverage includes session parsing, URL normalisation, language detection, ANSI stripping, editor smart-edit behaviour, preview HTML generation and bridge validation, SSE frame parsing, AI mode detection parity, the 14-theme registry, palette projection and contrast floors, and AI editor-context validation/redaction.

## Known Limitations

- The editor is a native monospace `TextInput` with a synchronised line-number gutter rather than an embedded CodeMirror/Monaco surface; there is no IntelliSense, multi-cursor, minimap, or inline AI completion.
- The file importer reads text files only; binary assets and ZIP archives are not supported. Export produces a JSON project bundle shared through the OS share sheet.
- Billing/wallet UI is unavailable until the backend exposes billing endpoints; the app shows backend entitlement errors rather than simulating purchases.
- Mobile has no Git integration because the web client has none.
- Real Firebase credentials (`EXPO_PUBLIC_FIREBASE_API_KEY`), optional Google OAuth client IDs, and a running NexPulse backend stack (MongoDB, Redis, Gateway, Auth, Project, File, AI, Terminal) are required for end-to-end device testing.

See `docs/MOBILE_WEB_FEATURE_PARITY.md` for the full parity matrix and remaining work.
