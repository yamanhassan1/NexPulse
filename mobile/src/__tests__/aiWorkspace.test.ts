import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanAiErrorMessage,
  findModel,
  isModelAvailable,
  mergeDoneContent,
} from "../utils/aiWorkspace.ts";
import type { AiModelOption } from "../types/api";

// ── Error sanitization ──────────────────────────────────────────────────

test("provider metadata is stripped from error messages", () => {
  const raw =
    'Provider returned error | metadata: {"raw":"{\\"detail\\":\\"Insufficient credits\\"}","provider_name":"ScaleDown"}';
  const message = cleanAiErrorMessage(raw);
  assert.ok(!message.includes("metadata"));
  assert.ok(!message.includes("provider_name"));
  assert.ok(!message.includes("ScaleDown"));
});

test("error categories map to safe actionable hints", () => {
  const cases: Array<[string, RegExp]> = [
    ["Provider returned error: Insufficient credits", /out of credits/i],
    ["429 Too Many Requests: rate limit exceeded", /rate-limiting/i],
    ["401 Unauthorized: invalid api key", /credentials/i],
    ["404 model not found", /not available/i],
    ["Network error: ECONNREFUSED", /connection/i],
    ["Request timeout after 30s", /timed out/i],
    ["400 Bad Request: invalid request body", /invalid/i],
    ["500 Internal Server Error", /internal error/i],
  ];
  for (const [raw, expected] of cases) {
    assert.match(cleanAiErrorMessage(raw), expected, raw);
  }
});

test("unknown errors fall back to the first safe line", () => {
  assert.equal(cleanAiErrorMessage("Something odd happened"), "Something odd happened");
  assert.equal(cleanAiErrorMessage(""), "The AI request failed.");
  assert.equal(cleanAiErrorMessage(undefined), "The AI request failed.");
});

// ── Model availability ─────────────────────────────────────────────────

const model = (overrides: Partial<AiModelOption> = {}): AiModelOption => ({
  id: "deepseek/deepseek-chat",
  name: "DeepSeek Chat",
  provider: "deepseek",
  ...overrides,
});

test("models are available unless the server says otherwise", () => {
  assert.equal(isModelAvailable(model()), true);
  assert.equal(isModelAvailable(model({ available: true })), true);
  assert.equal(isModelAvailable(model({ available: false })), false);
  assert.equal(isModelAvailable(undefined), false);
});

test("a stale selection resolves to nothing in the catalogue", () => {
  const models = [model()];
  assert.equal(findModel(models, "deepseek/deepseek-chat")?.name, "DeepSeek Chat");
  assert.equal(findModel(models, "removed/model"), undefined);
  assert.equal(findModel(models, ""), undefined);
});

// ── Done-event merging ─────────────────────────────────────────────────

test("valid streamed text is never overwritten by the done event", () => {
  assert.equal(
    mergeDoneContent({ existing: "A closure captures its lexical scope.", doneMessage: "Done" }),
    "A closure captures its lexical scope.",
  );
});

test("the legacy 'Done' placeholder is never shown as an answer", () => {
  const message = mergeDoneContent({ existing: "", doneMessage: "Done" });
  assert.ok(!/^done$/i.test(message));
  assert.match(message, /empty response/i);
});

test("an empty done event is reported honestly", () => {
  const message = mergeDoneContent({ existing: "", doneMessage: "", empty: true });
  assert.match(message, /empty response/i);
  assert.match(message, /retry/i);
});

test("a real final message fills an empty bubble", () => {
  assert.equal(
    mergeDoneContent({ existing: "", doneMessage: "Here is the answer." }),
    "Here is the answer.",
  );
});
