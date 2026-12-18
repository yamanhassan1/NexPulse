/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import {
  parseProjectEvent,
  remoteChangeAction,
} from "../utils/projectEvents.ts";

test("project events are parsed defensively", () => {
  assert.deepEqual(
    parseProjectEvent({
      projectId: "6b0c74f6b45210a6871a5200",
      type: "file:changed",
      at: "2026-01-01T00:00:00.000Z",
    }),
    {
      projectId: "6b0c74f6b45210a6871a5200",
      type: "file:changed",
      at: "2026-01-01T00:00:00.000Z",
    },
  );
  assert.equal(parseProjectEvent({ projectId: "../escape" }), null);
  assert.equal(parseProjectEvent(null), null);
  assert.equal(parseProjectEvent("event"), null);
});

test("remote changes reload clean buffers and warn on dirty ones", () => {
  assert.equal(
    remoteChangeAction({ serverRevision: "a", localRevision: "a", dirty: false }),
    "ignore",
  );
  assert.equal(
    remoteChangeAction({ serverRevision: "b", localRevision: "a", dirty: false }),
    "reload",
  );
  assert.equal(
    remoteChangeAction({ serverRevision: "b", localRevision: "a", dirty: true }),
    "conflict",
  );
  assert.equal(
    remoteChangeAction({ serverRevision: undefined, localRevision: "a", dirty: true }),
    "ignore",
  );
});
