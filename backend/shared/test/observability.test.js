import assert from "node:assert/strict";
import test from "node:test";
import {
  createObservabilityMiddleware,
  sanitizeLogFields,
} from "../src/http/observability.js";

test("sanitizeLogFields redacts credentials and bounds strings", () => {
  const fields = sanitizeLogFields({
    authorization: "Bearer secret",
    cookie: "session=private",
    refreshToken: "private",
    requestId: "request-123",
    message: "x".repeat(1000),
  });

  assert.equal(fields.authorization, "[redacted]");
  assert.equal(fields.cookie, "[redacted]");
  assert.equal(fields.refreshToken, "[redacted]");
  assert.equal(fields.requestId, "request-123");
  assert.equal(fields.message.length, 512);
});

test("observability middleware records method route status and duration", (t) => {
  const listeners = {};
  const res = {
    statusCode: 204,
    on(event, listener) {
      listeners[event] = listener;
    },
  };
  let nextCalled = false;
  const middleware = createObservabilityMiddleware({ service: "test" });

  const originalLog = console.log;
  let record;
  console.log = (line) => {
    record = JSON.parse(line);
  };
  t.after(() => {
    console.log = originalLog;
  });

  middleware(
    {
      method: "GET",
      path: "/health",
      requestId: "request-123",
      route: { path: "/health" },
    },
    res,
    () => {
      nextCalled = true;
    },
  );
  listeners.finish();

  assert.equal(nextCalled, true);
  assert.equal(record.event, "http_request");
  assert.equal(record.service, "test");
  assert.equal(record.requestId, "request-123");
  assert.equal(record.method, "GET");
  assert.equal(record.route, "/health");
  assert.equal(record.status, 204);
  assert.equal(typeof record.durationMs, "number");
});
