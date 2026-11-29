import assert from "node:assert/strict";
import test from "node:test";
import {
  assertInternalSecret,
  getInternalSecret,
  internalAuth,
  internalHeaders,
} from "../src/http/internalAuth.js";

const ENV_KEYS = ["INTERNAL_SECRET", "NODE_ENV", "HOST"];

const withEnv = (overrides, run) => {
  const previous = {};
  for (const key of ENV_KEYS) {
    previous[key] = process.env[key];
    if (key in overrides) process.env[key] = overrides[key];
    else delete process.env[key];
  }
  try {
    return run();
  } finally {
    for (const key of ENV_KEYS) {
      if (key in previous) process.env[key] = previous[key];
      else delete process.env[key];
    }
  }
};

const createRes = () => {
  const state = { statusCode: 200, body: null };
  const res = {
    status(code) {
      state.statusCode = code;
      return res;
    },
    json(payload) {
      state.body = payload;
      return res;
    },
  };
  return { res, state };
};

const createReq = (secret) => ({
  headers: secret === undefined ? {} : { "x-internal-secret": secret },
  get(name) {
    const lower = String(name).toLowerCase();
    return Object.keys(this.headers).includes(lower)
      ? this.headers[lower]
      : undefined;
  },
});

const runAuth = (secret) => {
  let nextCalled = false;
  const { res, state } = createRes();
  internalAuth(createReq(secret), res, () => {
    nextCalled = true;
  });
  return { nextCalled, state };
};

test("internalAuth allows the gateway when the shared secret matches (dev)", () => {
  withEnv({ INTERNAL_SECRET: "dev-internal-secret-value", NODE_ENV: "development" }, () => {
    const { nextCalled } = runAuth("dev-internal-secret-value");
    assert.equal(nextCalled, true);
  });
});

test("internalAuth rejects a missing internal secret header (dev)", () => {
  withEnv({ INTERNAL_SECRET: "dev-internal-secret-value", NODE_ENV: "development" }, () => {
    const { nextCalled, state } = runAuth(undefined);
    assert.equal(nextCalled, false);
    assert.equal(state.statusCode, 401);
    assert.equal(state.body.message, "unauthorized");
  });
});

test("internalAuth rejects a wrong internal secret (dev)", () => {
  withEnv({ INTERNAL_SECRET: "dev-internal-secret-value", NODE_ENV: "development" }, () => {
    const { nextCalled, state } = runAuth("wrong-secret");
    assert.equal(nextCalled, false);
    assert.equal(state.statusCode, 401);
  });
});

test("internalAuth allows open access in development when no secret is configured", () => {
  withEnv({ INTERNAL_SECRET: "", NODE_ENV: "development" }, () => {
    const { nextCalled } = runAuth(undefined);
    assert.equal(nextCalled, true);
  });
});

test("internalAuth fails closed in production when the secret is missing", () => {
  withEnv({ INTERNAL_SECRET: "", NODE_ENV: "production" }, () => {
    const { nextCalled, state } = runAuth(undefined);
    assert.equal(nextCalled, false);
    assert.equal(state.statusCode, 401);
  });
});

test("internalAuth fails closed in production when the secret is wrong", () => {
  withEnv({ INTERNAL_SECRET: "prod-internal-secret-value-long-enough", NODE_ENV: "production" }, () => {
    const { nextCalled, state } = runAuth("wrong-secret");
    assert.equal(nextCalled, false);
    assert.equal(state.statusCode, 401);
  });
});

test("internalAuth allows the gateway in production when the secret matches", () => {
  withEnv({ INTERNAL_SECRET: "prod-internal-secret-value-long-enough", NODE_ENV: "production" }, () => {
    const { nextCalled } = runAuth("prod-internal-secret-value-long-enough");
    assert.equal(nextCalled, true);
  });
});

test("internalHeaders returns no credential header when no secret is configured", () => {
  withEnv({ INTERNAL_SECRET: "", NODE_ENV: "development" }, () => {
    assert.deepEqual(internalHeaders(), {});
    assert.equal(getInternalSecret(), "");
  });
});

test("internalHeaders returns the gateway secret when configured", () => {
  withEnv({ INTERNAL_SECRET: "dev-internal-secret-value", NODE_ENV: "development" }, () => {
    assert.deepEqual(internalHeaders(), { "x-internal-secret": "dev-internal-secret-value" });
  });
});

test("assertInternalSecret allows a configured secret outside production", () => {
  withEnv({ INTERNAL_SECRET: "dev-internal-secret-value", NODE_ENV: "development" }, () => {
    assert.equal(assertInternalSecret("ai"), true);
  });
});

test("assertInternalSecret allows open mode when no secret is set (dev)", () => {
  withEnv({ INTERNAL_SECRET: "", NODE_ENV: "development" }, () => {
    assert.equal(assertInternalSecret("ai"), false);
  });
});

test("assertInternalSecret fails fast in production when the secret is missing", () => {
  const originalExit = process.exit;
  const exitCalls = [];
  process.exit = (code) => {
    exitCalls.push(code);
    throw new Error("process.exit called");
  };
  try {
    withEnv({ INTERNAL_SECRET: "", NODE_ENV: "production" }, () => {
      assert.throws(() => assertInternalSecret("ai"), /process.exit called/);
      assert.deepEqual(exitCalls, [1]);
    });
  } finally {
    process.exit = originalExit;
  }
});

test("assertInternalSecret fails fast in production when the secret is weak", () => {
  const originalExit = process.exit;
  const exitCalls = [];
  process.exit = (code) => {
    exitCalls.push(code);
    throw new Error("process.exit called");
  };
  try {
    withEnv({ INTERNAL_SECRET: "short", NODE_ENV: "production" }, () => {
      assert.throws(() => assertInternalSecret("ai"), /process.exit called/);
      assert.deepEqual(exitCalls, [1]);
    });
  } finally {
    process.exit = originalExit;
  }
});

test("assertInternalSecret accepts a sufficiently strong secret in production", () => {
  withEnv({ INTERNAL_SECRET: "a".repeat(64), NODE_ENV: "production" }, () => {
    assert.equal(assertInternalSecret("ai"), true);
  });
});