# NexPulse RC1 Release Readiness

## 1. Executive summary

The repository builds, every automated suite is green, and the unauthenticated Web
application was validated in a real browser (Edge/Playwright) at desktop and mobile
widths, including theme switching. The Android application is installed and working on
the Nubia P615F02, and the Git/terminal backends are verified.

RC1 **cannot** be declared production-ready: the release artifact is **debug-signed**,
no production keystore, HTTPS gateway, OAuth fingerprints, or web Firebase key are
configured, and the two-client synchronization scenarios cannot be executed without a
second authenticated session. Internal RC testing with the current debug-signed APK is
possible.

**RC1 artifact:** debug-signed release APK, SHA-256
`C875B4EDA47B6F1F538E2976BD3A69802EA9EE82F45A590EBBFFEE6FDD9B9E60`.

## 2. Repository and environment identity

- Repository: `C:\N` (branch `main`, last commit `6285c3c`).
- Working tree at inspection: 32 tracked modifications, 35 untracked entries (all
  pre-existing work from the IDE-upgrade effort; no commits were created).
- Mobile: Expo SDK 58.1.4, React Native 0.88.2, React 19, package `com.nexpulse.app`,
  `versionCode 1`, `versionName "1.0.0"`.
- Devices: Nubia P615F02 (`YBZ2577PKAAC018886`) connected. Installed app
  `versionName=1.0.0`, `versionCode=1`, last updated 2026-12-18 05:13.
- Services running: gateway 8000, auth 8001, project 8002, file 8003, AI 8004,
  terminal 8005, Redis 6379, Metro 8081, Vite 5173.
- APK artifacts preserved: 5 APKs and 27 screenshots in `C:\N\releases`.

## 3. Configuration status

| Item | Status |
| --- | --- |
| Android release signing | **BLOCKED** – no `NEXPULSE_RELEASE_*` values; `build.gradle` explicitly falls back to the debug keystore |
| Production keystore | **BLOCKED** – not provided |
| HTTPS gateway URL | **BLOCKED** – release builds reject cleartext by design |
| OAuth SHA-1/SHA-256 | **BLOCKED** – cannot be registered without the production certificate |
| Web Firebase key | **BLOCKED** – `frontend/.env` holds a placeholder; a real key was only injected at runtime for testing, no file changed |
| Version | `1.0.0` / `1` – must be bumped before a store upload |

The build does not silently claim production readiness: `apksigner` shows the release
APK signed with `CN=Android Debug` (SHA-256 `fac61745…033b9c`).

## 4. Security review

- Remote URLs: HTTPS only, no embedded credentials, private/loopback/internal hosts
  rejected (IPv4, IPv6, IPv4-mapped).
- DNS is re-resolved immediately before fetch/push/pull (rebinding mitigation).
- Redirects disabled (`http.followRedirects=false`); proxy environment cleared and
  `http.proxy=` forced.
- Git hooks isolated (`core.hooksPath` outside the repo); `.git` path segments cannot be
  materialized from project files.
- Token only via `NEXPULSE_GIT_TOKEN` in the credential helper's environment; remote
  URLs are redacted in responses.
- Project ownership enforced on every Git/search route (other users receive `404`).
- **Residual risk:** Git performs its own DNS resolution after validation, so a TOCTOU
  window remains. Complete SSRF prevention is not claimed.

## 5. Android device validation

The device was in active use by another application during this milestone, so no
UI session was seized and no session was logged out. NOT TESTED this round: the new
merge/conflict/remote mobile workflows. Previously verified on the same device:
authentication and session restore, project listing, file tree/loading, terminal
connection and command execution, Source Control status rendering, keyboard behavior.

## 6. Browser validation

Edge via Playwright against `http://localhost:5173`:

| Viewport | Title | Horizontal overflow | Errors |
| --- | --- | --- | --- |
| 1440×900 | `NexPulse \| Project Workspace` | 0 px | expected `401 /api/me` only |
| 390×844 | `NexPulse \| Project Workspace` | 0 px | expected `401 /api/me` only |

- Sign-in screen fully rendered; no page errors; no failed requests other than the
  expected unauthenticated probe.
- Theme switching validated: One Dark `rgb(40,44,52)` → GitHub Light `rgb(255,255,255)`.
- Screenshots: `C:\N\releases\screenshots\rc1-web-{desktop,mobile}.png` and
  `rc1-web-{desktop,mobile}-light.png`.
- **NOT VERIFIED:** authenticated workspace, Source Control, conflict UI, remotes,
  terminal, AI, search, synchronization (requires a real signed-in session).

## 7. Cross-client synchronization status

- Backend pipeline verified: file-service events → Redis `nexpulse:project-events`
  (captured from a real write) → Socket.IO project rooms (unit tests).
- Single-client behavior and subscription authorization are implemented.
- **NOT VERIFIED:** live two-client scenarios (Web↔Mobile file create/modify/delete,
  clean reload, dirty conflict, Git status refresh, reconnect). No second
  authenticated session exists and none was fabricated.

## 8. Git and terminal validation

- Git backend verified on scratch repositories: status, stage, unstage, commit,
  history, branches, checkout, merge conflict mirroring, resolve both/current/incoming,
  abort, commit blocking while conflicted, remotes, fetch/push/pull, credential and
  path rejections. Scratch project and remotes were removed.
- Terminal: connection and command execution verified on the physical device in an
  earlier phase; the terminal service crash and write-payload bugs were fixed.
- **Terminal selector decision:** DEFERRED. A tabbed in-screen selector requires moving
  socket/output state into a shared session context; the current multi-session model
  (independent screens) is stable and a refactor would risk the working terminal,
  keyboard behavior and session isolation. Deferred with technical justification.

## 9. Regression results

| Suite | Baseline | RC1 result |
| --- | ---: | ---: |
| File service | 39/39 | ✅ 39/39 |
| Terminal service | 41/41 | ✅ 41/41 |
| AI service | 75/75 | ✅ 75/75 |
| Project service | 1/1 | ✅ 1/1 |
| Mobile tests | 45/45 | ✅ 45/45 |
| Web tests | 161/161 | ✅ 161/161 |
| Mobile TypeScript | pass | ✅ pass |
| Mobile lint | 0 errors / 18 warnings | ✅ same |
| Web lint | pass | ✅ pass |
| Web production build | pass | ✅ pass |
| Android debug build | pass | ✅ (unchanged sources since last build) |
| Android release build | pass | ✅ (debug-signed) |

No new failures; no pre-existing failure was hidden.

## 10. Artifact hashes and signatures

| Artifact | Size | SHA-256 | Signer |
| --- | ---: | --- | --- |
| `mobile/android/app/build/outputs/apk/debug/app-debug.apk` | 204,379,553 B | `6CDD17C93EE99096DAC600DC12A1B1B23D0B93A9A6F22D68584CA0E1078E2E87` | Android Debug |
| `mobile/android/app/build/outputs/apk/release/app-release.apk` | 99,871,145 B | `C875B4EDA47B6F1F538E2976BD3A69802EA9EE82F45A590EBBFFEE6FDD9B9E60` | Android Debug |
| `releases/NexPulse-release.apk` (older copy) | 99,812,617 B | `B34CF38832C9B33F2D8DC43BAFC6D966F9B8C690237E5F842C9BBD2A4D5FCF67` | Android Debug |

Both current APKs are signed by `CN=Android Debug` (cert SHA-256
`fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`) – **not**
production-signed. No existing artifact was overwritten.

## 11. Remaining blockers

1. Production keystore and the four `NEXPULSE_RELEASE_*` values.
2. HTTPS gateway endpoint for release builds.
3. Production OAuth SHA-1/SHA-256 registration.
4. Real `VITE_FIREBASE_API_KEY` in `frontend/.env` (not modified here).
5. A legitimate second authenticated client for cross-client and authenticated browser testing.
6. Version bump before store submission.

## 12. Exact user actions required

1. Provide/keep a production keystore outside the repository and set:
   `NEXPULSE_RELEASE_STORE_FILE`, `NEXPULSE_RELEASE_STORE_PASSWORD`,
   `NEXPULSE_RELEASE_KEY_ALIAS`, `NEXPULSE_RELEASE_KEY_PASSWORD`.
2. Deploy or provide an HTTPS gateway URL and build with `EXPO_PUBLIC_API_URL=https://…`.
3. Register the production certificate fingerprints in Google Cloud/Firebase.
4. Put the genuine Firebase web API key in `frontend/.env` (or an approved environment mechanism).
5. Provide a test account or second device session for authenticated browser and two-client sync validation.
6. Approve testing on the Nubia device when it is not in use, and approve any logout test.

## 13. Final release recommendation

**BLOCKED — USER CONFIGURATION REQUIRED**

The current debug-signed APK is acceptable for **internal RC testing** only. It must
not be distributed as a production release until items 11–12 are resolved.
