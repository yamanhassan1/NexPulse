import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { setupGracefulShutdown } from "../src/http/gracefulShutdown.js";

class FakeProcess extends EventEmitter {
  constructor(platform = "linux") {
    super();
    this.platform = platform;
    this.exits = [];
  }

  exit(code) {
    this.exits.push(code);
  }
}

class FakeServer extends EventEmitter {
  closeCount = 0;

  close(callback) {
    this.closeCount += 1;
    callback();
  }
}

test("graceful shutdown runs cleanup once for repeated signals", async () => {
  const processRef = new FakeProcess();
  const server = new FakeServer();
  let cleanupCount = 0;
  setupGracefulShutdown({
    label: "test",
    server,
    processRef,
    shutdownGraceMs: 100,
    onShutdown: async () => {
      cleanupCount += 1;
    },
  });

  processRef.emit("SIGTERM");
  processRef.emit("SIGINT");
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(server.closeCount, 1);
  assert.equal(cleanupCount, 1);
  assert.deepEqual(processRef.exits, [0]);
});

test("graceful shutdown forces a non-zero exit after the configured grace period", async () => {
  const processRef = new FakeProcess();
  const server = new FakeServer();
  server.close = () => {};
  setupGracefulShutdown({
    label: "test",
    server,
    processRef,
    shutdownGraceMs: 5,
  });

  processRef.emit("SIGTERM");
  await new Promise((resolve) => setTimeout(resolve, 15));

  assert.deepEqual(processRef.exits, [1]);
});

test("Windows registers SIGBREAK for graceful termination", async () => {
  const processRef = new FakeProcess("win32");
  const server = new FakeServer();
  setupGracefulShutdown({
    label: "test",
    server,
    processRef,
    shutdownGraceMs: 100,
  });

  processRef.emit("SIGBREAK");
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(server.closeCount, 1);
  assert.deepEqual(processRef.exits, [0]);
});
