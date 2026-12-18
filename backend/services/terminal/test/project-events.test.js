import assert from "node:assert/strict";
import test from "node:test";
import { parseProjectEvent, projectRoom } from "../src/projectEvents.js";

test("valid project events are parsed and normalized", () => {
  const event = parseProjectEvent(
    JSON.stringify({ projectId: "6b0c74f6b45210a6871a5200", type: "file:changed", at: "2026-01-01T00:00:00.000Z" }),
  );
  assert.deepEqual(event, {
    projectId: "6b0c74f6b45210a6871a5200",
    type: "file:changed",
    at: "2026-01-01T00:00:00.000Z",
  });
});

test("malformed or unsafe events are rejected", () => {
  assert.equal(parseProjectEvent("not json"), null);
  assert.equal(parseProjectEvent(JSON.stringify({ projectId: "../etc" })), null);
  assert.equal(parseProjectEvent(JSON.stringify({ type: "file:changed" })), null);
  assert.equal(parseProjectEvent(JSON.stringify(null)), null);
});

test("project rooms are namespaced by project id", () => {
  assert.equal(projectRoom("abc"), "project:abc");
  assert.equal(projectRoom(undefined), "project:");
});
