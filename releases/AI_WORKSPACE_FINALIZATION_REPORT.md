# AI Workspace Finalization Report

Date: 2026-12-20
Repository: `C:\N` (no commits created; only `C:\N` touched)

## Status Summary

| Area | Status |
|---|---|
| Empty assistant responses (Phase 1) | **PASS** (code + automated tests); device re-check **BLOCKED** |
| Server-authoritative model catalogue (Phase 2) | **PASS** (code + automated tests) |
| Responsive mode selector (Phase 3) | **PASS** (code); 360dp device check **BLOCKED** |
| Provider error handling (Phase 4) | **PASS** (unit-tested); device matrix **NOT TESTED** |
| AI screen automated testing (Phase 5) | **PARTIAL** - logic-level tests added; render-level tests **BLOCKED** (no RN renderer in the project) |
| Navigation type-safety (Phase 6) | **PASS** - all 18 ESLint warnings eliminated |
| AI context efficiency preserved (Phase 7) | **PASS** - existing intent tests all green |
| Final QA (Phase 8) | **PASS** for automated suites; physical device **BLOCKED** |

## Root Cause - Empty Assistant Responses

Evidence from the Nubia session (`ScaleDown: Toolcall Fast (free)`):

1. The tool-biased model emitted one tool call (`get_file` with a non-existent id), which returned `FILE_NOT_FOUND`.
2. The tool budget for a general question is 1, so the next graph step ran with no tools bound.
3. The model then returned an assistant message with **no text and no tool calls**.
4. The controller only persisted/sent text when `finalMessage` was non-empty, and the `done`
   event used `message: finalMessage || "Done"`.
5. The client filled the empty assistant bubble with that `done` message, so "Done"
   (and the earlier truncated "Aw" case) appeared as if it were the model's answer.

The model produced no user-facing text; the app then fabricated one.

## Backend Changes

- `backend/services/ai/src/graph/graph.js`
  - If an agent response contains neither text nor tool calls, the graph retries once
    with an explicit plain-text instruction and no tools. Stray tool calls from the
    retry are dropped so the turn can only end with text.
  - The retried message (`finalResponse`) is what flows into proposal handling and the
    final `messages` return.
- `backend/services/ai/src/controllers/ai.controller.js`
  - Removed the `"Done"` fallback. When a turn ends without text:
    - proposal created -> "I prepared a change proposal. Review the changes below before applying them."
    - tool calls made -> "I inspected the project but could not produce a final answer. Retry the request or choose a different model."
    - otherwise -> "The model returned an empty response. Retry the request or choose a different model."
  - The `done` event carries `empty: true`, and the task log records `outcome: "empty"`
    (never silently `completed`).
  - The assistant turn (real or notice text) is persisted consistently; empty content
    is never persisted and never overwrites streamed text.
- `backend/services/ai/src/utils/responseOutcome.js` (new) - testable message builder.
- `backend/services/ai/src/utils/llm.js`
  - `isSelectableModelId()` is now the single validation rule shared by the catalogue
    and chat validation.

## Model Catalogue Consistency (Phase 2)

- `GET /api/ai/models` now returns `available` per entry, computed with the same rule the
  chat endpoint enforces. The mobile selector disables rows with `available: false`,
  labels them "unavailable", and warns when the currently selected model disappeared
  (stale catalogue).
- Display names stay separate from provider IDs (`name` vs `id`).
- No second hardcoded catalogue exists in the mobile app.
- Stale/removed model after selection: the chat endpoint rejects it with a clear 400
  ("The requested AI model is not available." or "The requested AI model ID is invalid."),
  which the client shows in the error banner.

Example seen on device: `~google/gemini-helium-latest` was listed but rejected by
validation - it is now flagged unavailable instead of being selectable.

## Responsive Mode Selector (Phase 3)

- The mode row no longer uses a horizontal scroller squeezed by the Retry button.
- Chips (Auto / Ask / Build / Agent) live in a wrapping flex row (`flexWrap: "wrap"`,
  `flex: 1`), so every mode stays visible at 360dp and Retry keeps its own space.
- The Auto chip label is shortened to "Auto" (the resolved mode is still shown in the
  composer placeholder).
- Chips have a 30dp minimum height; touch targets remain practical.

## Provider Error Handling (Phase 4)

`cleanAiErrorMessage` (now in `mobile/src/utils/aiWorkspace.ts`) strips provider metadata
and maps categories to safe, actionable text:

| Category | Hint |
|---|---|
| Insufficient credits | top up or choose another model |
| Rate limit / 429 | wait and retry |
| Authentication / 401 / 403 | check provider configuration or sign in |
| Model unavailable / 404 | choose a different model |
| Network interruption | check connection and retry |
| Timeout | retry |
| Invalid request / 400 | adjust prompt or context |
| Provider internal / 5xx | retry in a moment |

Raw metadata, credentials and stack traces are never displayed. Unit-tested for all eight
categories. The device error matrix was not re-run (device disconnected).

## New Test Coverage (Phase 5)

Backend (`backend/services/ai`): 80 -> **85** tests
- `test/responseOutcome.test.js` (3): no "Done" answer, tool-run-without-answer text,
  proposal notice.
- `test/models.test.js` (+1 updated, +1 new): catalogue `available` flags, shared ID rule.

Mobile (`mobile`): 47 -> **56** tests
- `src/__tests__/aiWorkspace.test.ts` (9): metadata stripping, eight error categories,
  unknown-error fallback, model availability, stale selection lookup, done-merge
  (preserves streamed text, rejects "Done", reports empty, accepts real text).

Render-level screen tests (initial render, streaming UI, stop button, history sheet,
proposals, keyboard composer) are **BLOCKED**: the project has no React Native renderer
or `@testing-library/react-native` installed, and the established runner is `node:test`.
Installing a renderer offline would change the project's dependencies; logic-level tests
plus real-device validation are used instead. Component tests would not prove backend
integration in any case.

## Navigation Type-Safety (Phase 6)

- New `mobile/src/navigation/types.ts`: `RootStackParamList`, `MainTabParamList`,
  `AiRouteParams`, plus `StackNavigation`, `TabNavigation<T>`, `StackRoute<T>`, `TabRoute<T>`.
- All screens that used `useNavigation<any>()` / `useRoute<any>()` now use these types
  (11 screens, including the AI workspace).
- No behavior change; `navigate`/`push` call sites type-check against the real routes.
- ESLint went from **18 warnings** to **0**.

## Regression Results (Phase 8)

| Suite | Baseline | Now | Status |
|---|---|---|---|
| Mobile TypeScript | PASS | PASS | PASS |
| Mobile ESLint | 0 errors / 18 warnings | 0 errors / 0 warnings | PASS |
| Mobile tests | 47/47 | 56/56 | PASS |
| AI service tests | 80/80 | 85/85 | PASS |
| File service tests | - | 39/39 | PASS |
| Project service tests | - | 1/1 | PASS |
| Terminal service tests | - | 41/41 | PASS |
| Web tests | 161/161 | 161/161 | PASS |

Intent-based context efficiency regression suite (general, active-file, project,
project-wide, duplicate reads, budgets) is part of the AI service tests and stayed green.

## Physical Device Results

**BLOCKED** - the Nubia P615F02 is no longer attached to adb in this session
(`adb devices` returns no devices). No device claims are made for these changes.
Previously verified on the device (before this change set): mode bar, model sheet,
history, streaming/stop, dark/light themes, keyboard composer.

Not re-run on device: empty response, normal response, partial response, model selection,
unavailable model, 360dp layout, keyboard behavior, proposal approval, deletion confirmation.

## APK Details

A fresh release APK was built from the final code (`gradlew assembleRelease`, BUILD SUCCESSFUL):

- Path: `mobile/android/app/build/outputs/apk/release/app-release.apk`
- Size: **99,885,565 bytes**
- SHA-256: `47FF22A330625B54646281A61A851F1ED2FC2C425D13190B6AEF412246DB1A9A`
- Signing: local-testing fallback (debug keystore; no `NEXPULSE_RELEASE_*` production signing configured)

Install was **BLOCKED**: the Nubia P615F02 was not attached to adb at build time. Install with
`adb install -r mobile/android/app/build/outputs/apk/release/app-release.apk` once the phone is connected.

## Remaining Defects and Limitations

- Render-level AI screen tests are missing (no RN test renderer in the project).
- The free tool-biased model can still produce low-quality or empty answers; the app now
  reports this honestly instead of fabricating "Done".
- Cancelled turns are not persisted server-side (streamed partial text is kept on the
  client only) - unchanged behavior, documented rather than silently altered.
- Device validation of this change set must be re-run once the phone is connected.

## Release Recommendation

**Conditional RC**: the code-level work is complete and all automated suites are green,
but the change set is not device-verified. Re-run the device checklist (empty response,
model unavailability, 360dp mode bar, proposal approval + deletion confirmation) before
promoting this build.
