import assert from "node:assert/strict";
import test from "node:test";
import { createTerminalSessionTimers } from "../src/sessionTimers.js";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("terminal idle warning is emitted before idle termination", async () => {
  const warnings = [];
  const expired = [];
  const timers = createTerminalSessionTimers({
    idleTimeoutMs: 30,
    idleWarningMs: 10,
    reconnectGraceMs: 20,
    onIdleWarning: (session) => warnings.push(session.id),
    onIdle: (session) => expired.push(session.id),
    onDisconnectExpired() {},
  });
  const session = {
    id: "warning",
    terminating: false,
    idleTimer: null,
    idleWarningTimer: null,
    disconnectTimer: null,
    disconnectedAt: null,
  };

  timers.touch(session);
  await delay(25);
  assert.deepEqual(warnings, ["warning"]);
  assert.deepEqual(expired, []);
  await delay(10);
  assert.deepEqual(expired, ["warning"]);
  timers.clear(session);
});

test("terminal idle timeout resets on activity and ignores terminated sessions", async () => {
  const expired = [];
  const timers = createTerminalSessionTimers({
    idleTimeoutMs: 20,
    reconnectGraceMs: 30,
    onIdle: (session) => expired.push(session.id),
    onDisconnectExpired() {},
  });
  const session = {
    id: "active",
    terminating: false,
    idleTimer: null,
    disconnectTimer: null,
    disconnectedAt: null,
  };

  timers.touch(session);
  await delay(12);
  timers.touch(session);
  await delay(12);
  assert.deepEqual(expired, []);
  await delay(15);
  assert.deepEqual(expired, ["active"]);

  session.terminating = true;
  timers.touch(session);
  await delay(25);
  assert.deepEqual(expired, ["active"]);
  timers.clear(session);
});

test("terminal sessions resume during grace and expire after it", async () => {
  const expired = [];
  const timers = createTerminalSessionTimers({
    idleTimeoutMs: 100,
    reconnectGraceMs: 20,
    onIdle() {},
    onDisconnectExpired: (session) => expired.push(session.id),
  });
  const session = {
    id: "recoverable",
    terminating: false,
    idleTimer: null,
    disconnectTimer: null,
    disconnectedAt: null,
  };

  timers.disconnect(session);
  assert.equal(timers.resume(session), true);
  await delay(25);
  assert.deepEqual(expired, []);

  timers.disconnect(session);
  await delay(25);
  assert.deepEqual(expired, ["recoverable"]);
  assert.equal(timers.resume(session), false);
  timers.clear(session);
});

test("terminal pauses idle expiry while disconnected and re-arms on resume", async () => {
  const expired = [];
  const timers = createTerminalSessionTimers({
    idleTimeoutMs: 40,
    reconnectGraceMs: 60_000,
    onIdle: (session) => expired.push(session.id),
    onDisconnectExpired: (session) => expired.push(`expired:${session.id}`),
  });
  const session = {
    id: "paused",
    terminating: false,
    idleTimer: null,
    idleWarningTimer: null,
    disconnectTimer: null,
    disconnectedAt: null,
  };

  timers.touch(session);
  timers.disconnect(session);
  await delay(50);
  assert.deepEqual(expired, []);

  assert.equal(timers.resume(session), true);
  await delay(10);
  assert.deepEqual(expired, []);

  timers.clear(session);
});

test("terminal ignores resume and idle activity for terminated sessions", async () => {
  const expired = [];
  const timers = createTerminalSessionTimers({
    idleTimeoutMs: 20,
    reconnectGraceMs: 60_000,
    onIdle: (session) => expired.push(session.id),
    onDisconnectExpired: (session) => expired.push(`expired:${session.id}`),
  });
  const session = {
    id: "stopped",
    terminating: true,
    idleTimer: null,
    idleWarningTimer: null,
    disconnectTimer: null,
    disconnectedAt: null,
  };

  assert.equal(timers.resume(session), false);
  timers.touch(session);
  timers.disconnect(session);
  await delay(40);
  assert.deepEqual(expired, []);
});