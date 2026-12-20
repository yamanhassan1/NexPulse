# RC1 Authenticated Mobile Test Report

## A. Environment

- **Repository:** `C:\N` (branch `main`, HEAD `106df1f`; 10 modified + 7 untracked entries preserved, no commits).
- **Device:** Nubia P615F02 (`YBZ2577PKAAC018886`), Android 16 / SDK 36.
- **APK under test:** debug variant installed over the release build (same signing certificate, application data preserved), NexPulse `1.0.0` (`versionCode 1`).
  - Debug APK SHA-256: `6CDD17C93EE99096DAC600DC12A1B1B23D0B93A9A6F22D68584CA0E1078E2E87`
  - Previously tested release APK SHA-256: `91929C4AA58A507034871BD9DDFA455A4964A750536BBABCB6FF4DFBD428E545`
- **Gateway configuration:** local development gateway (`http://localhost:8000` through `adb reverse tcp:8000`); the release build correctly refused the cleartext URL, the debug build accepted it.
- **Authentication availability:** the user's own stored session was restored by the app (no credentials were entered, captured or logged by the agent). No account, token or session was created, changed or logged out.

## B. Test matrix

| Area | Test case | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| App | Launch / session restore | Opens authenticated workspace | Home as user, 5 projects | PASS |
| AI | AI workspace opens | Header, model, history, composer | All present | PASS |
| AI | Header identity and controls | Compact header with history/new/model | Rendered with accessibility labels | PASS |
| AI | Composer keyboard handling | Not covered by IME | Composer repositions above keyboard | PASS |
| AI | Send simple question | User message once, stream starts | Sent once; stop control appeared | PASS |
| AI | Streaming progression | Text renders progressively | Partial content rendered during stream | PASS |
| AI | Stream termination state | Stop cleared when stream ends | Cleared after the backend error | PASS |
| AI | Backend error surfaced | Accurate error message | "The ask tool-call limit (8) was reached." | PASS |
| AI | Duplicate messages | No duplicates | Question appears once | PASS |
| AI | Auto-scroll to newest message | Newest turn visible | **FAIL** - stayed at the top; fixed; retest PASS after reload | FAIL → FIXED |
| AI | Code block presentation | Formatted, scrollable blocks | Rendered with language header | PASS |
| AI | Stop generation button | Stops the stream | Not exercised (stream ended by backend error) | NOT TESTED |
| AI | Model selector sheet | Opens, lists backend models | Sheet interaction could not be driven reliably by automation | NOT TESTED |
| AI | Conversation history | Search, switch, rename | Not exercised | NOT TESTED |
| AI | Quick actions | Fills composer with context prompt | Verified on device in an earlier run | PASS (earlier run) |
| AI | Proposal / approval / rollback | Review, approve, reject, rollback | Not exercised in this pass | NOT TESTED |
| Git | Source Control screen | Real repository state | `clock · main · 3 changes · UNTRACKED (3)` | PASS |
| Git | Stage/commit/merge/remotes on device | Real operations | Backend integration-tested; device UI not exercised this pass | NOT TESTED |
| Terminal | Connect and execute commands | Ready shell, `pwd`, `ls` | Verified earlier this session on this device | PASS (earlier run) |
| Search | Search/replace on device | Real matches | Not exercised in this pass | NOT TESTED |
| Sync | Two-client synchronization | Independent client refresh | Second authenticated client unavailable | BLOCKED |

## C. Defect report

### Defect 1 - AI conversation does not follow the newest message
- **Severity:** Medium (UI/state-management defect).
- **Reproduction:** open a long AI conversation, then send a message. The new user/assistant turns remain below the fold; the list stays at its previous offset.
- **Root cause:** the conversation `FlatList` is virtualized and was only auto-scrolled from `onContentSizeChange` while an `atBottom` flag was true; there was no explicit scroll after loading a conversation or sending.
- **Files changed:** `mobile/src/screens/AiAssistantScreen.tsx`.
- **Fix:** added `scrollToLatest()` (sets the follow state, then `scrollToEnd` on the next two animation frames) and call it after conversation load, after sending, and from the scroll-to-latest control.
- **Regression test:** no automated UI test exists; behavior retested manually on the Nubia device.
- **Retest result:** PASS - after relaunching, the newest user message is visible without manual scrolling.

### Finding 2 - Ask mode over-reads project context
- **Severity:** Medium.
- **Evidence:** a one-sentence question consumed 8 tool calls and 42,834 input tokens (AI service log), ending in `ask tool-call limit reached`.
- **Classification:** backend/AI behavior, not a mobile UI defect. Not modified in this pass (out of scope without backend evidence of a bug).
- **Recommendation:** narrow ask-mode context/tool usage for general questions.

## D. Feature coverage

| Feature | Coverage |
| --- | --- |
| AI workspace | Partial - rendering, sending, streaming, error state verified |
| Streaming | Verified (progression, termination, accurate error) |
| Model selection | NOT TESTED |
| Conversation history | NOT TESTED |
| Quick actions | Verified (earlier run) |
| File proposals | NOT TESTED |
| Approval and rollback | NOT TESTED |
| Source Control | Partial - screen/status verified; operations NOT TESTED this pass |
| Terminal | Verified earlier this session |
| Search | NOT TESTED this pass |
| Synchronization | NOT VERIFIED - needs a second authenticated client |

## E. Final recommendation

**READY FOR EXTENDED RC VALIDATION**

The authenticated mobile AI workspace functions (send, stream, terminate, error surfacing) with one reproducible UI defect found and fixed. Broader validation (model sheet, history, proposals/rollback, Git operations, search, two-client sync) remains outstanding, and production distribution is still blocked by signing/HTTPS configuration.

No Git commits were created and `C:\NexPulse` was not modified.
