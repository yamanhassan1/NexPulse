import assert from "node:assert/strict";
import test from "node:test";
import { emptyResponseMessage } from "../src/utils/responseOutcome.js";

test("an empty answer is never presented as 'Done'", () => {
  const message = emptyResponseMessage();
  assert.ok(!/^done$/i.test(message));
  assert.match(message, /empty response/i);
  assert.match(message, /retry/i);
});

test("a tool run without a final answer says so", () => {
  const message = emptyResponseMessage({ toolCallCount: 2 });
  assert.match(message, /inspected the project/i);
  assert.match(message, /retry/i);
});

test("a created proposal is reported even without assistant text", () => {
  const message = emptyResponseMessage({ proposalCreated: true, toolCallCount: 1 });
  assert.match(message, /change proposal/i);
  assert.match(message, /review/i);
});
