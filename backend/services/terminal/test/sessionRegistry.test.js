import assert from "node:assert/strict";
import test from "node:test";
import { createSessionRegistry } from "../src/sessionRegistry.js";

test("session registry stores, replaces, and clears socket sessions", () => {
  const registry = createSessionRegistry();
  assert.equal(registry.size(), 0);

  const session = { socketId: "socket-1", projectId: "project-1" };
  registry.set("socket-1", session);
  assert.equal(registry.size(), 1);
  assert.equal(registry.get("socket-1"), session);
  assert.equal(registry.has("socket-1"), true);
  assert.deepEqual([...registry.values()], [session]);
  assert.deepEqual([...registry.entries()], [["socket-1", session]]);

  registry.set("socket-1", null);
  assert.equal(registry.size(), 0);
  assert.equal(registry.get("socket-1"), null);
});

test("session registry finds live sessions by project for termination cleanup", () => {
  const registry = createSessionRegistry();
  registry.set("socket-1", { socketId: "socket-1", projectId: "project-1" });
  registry.set("socket-2", { socketId: "socket-2", projectId: "project-2" });
  registry.set("socket-3", { socketId: "socket-3", projectId: "project-1" });

  assert.deepEqual(registry.findByProject("project-1"), ["socket-1", "socket-3"]);
  assert.deepEqual(registry.findByProject("missing"), []);
});