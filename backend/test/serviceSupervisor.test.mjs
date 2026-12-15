import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  createServiceSupervisor,
  readSupervisorConfig,
  restartDelayMs,
} from "../serviceSupervisor.mjs";

class FakeChild extends EventEmitter {
  constructor(pid) {
    super();
    this.pid = pid;
    this.kills = [];
  }

  kill(signal) {
    this.kills.push(signal);
    setImmediate(() => this.emit("exit", 0, signal));
    return true;
  }
}

const quietLogger = {
  info() {},
  warn() {},
  error() {},
};

const fastConfig = (overrides = {}) => ({
  startupTimeoutMs: 30,
  startupPollIntervalMs: 1,
  healthCheckIntervalMs: 60000,
  healthFailureThreshold: 2,
  maxRestartAttempts: 2,
  restartBaseDelayMs: 1,
  restartMaxDelayMs: 5,
  restartStabilityMs: 60000,
  shutdownGraceMs: 30,
  ...overrides,
});

const waitFor = async (predicate) => {
  const deadline = Date.now() + 500;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.fail("condition did not become true before timeout");
};

test("configuration validates bounded lifecycle settings", () => {
  assert.equal(
    readSupervisorConfig({
      NEXPULSE_STARTUP_TIMEOUT_MS: "1000",
      NEXPULSE_RESTART_MAX_ATTEMPTS: "4",
    }).startupTimeoutMs,
    1000,
  );
  assert.equal(
    readSupervisorConfig({ NEXPULSE_RESTART_MAX_ATTEMPTS: "0" }).maxRestartAttempts,
    0,
  );
  assert.throws(
    () => readSupervisorConfig({ NEXPULSE_STARTUP_TIMEOUT_MS: "0" }),
    /NEXPULSE_STARTUP_TIMEOUT_MS/,
  );
});

test("start-all returns a non-zero exit code for invalid startup configuration", () => {
  const startAllPath = fileURLToPath(new URL("../start-all.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [startAllPath], {
    cwd: path.dirname(startAllPath),
    env: { ...process.env, NEXPULSE_STARTUP_TIMEOUT_MS: "0" },
    encoding: "utf8",
    timeout: 5000,
    windowsHide: true,
  });

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Startup failed: NEXPULSE_STARTUP_TIMEOUT_MS/);
});

test("restart delay uses capped exponential backoff with jitter", () => {
  assert.equal(restartDelayMs({ attempt: 1, baseMs: 100, maxMs: 250, random: () => 0.5 }), 100);
  assert.equal(restartDelayMs({ attempt: 3, baseMs: 100, maxMs: 250, random: () => 0.99 }), 250);
});

test("independent services start concurrently and the gateway waits for readiness", async () => {
  const spawned = [];
  const supervisor = createServiceSupervisor({
    services: [
      { name: "auth", readyUrl: "http://auth/ready" },
      { name: "file", readyUrl: "http://file/ready" },
    ],
    gateway: { name: "gateway", readyUrl: "http://gateway/ready" },
    spawnChild: (service) => {
      spawned.push(service.name);
      return new FakeChild(spawned.length);
    },
    fetchImpl: async () => ({ ok: true, status: 200 }),
    config: fastConfig(),
    logger: quietLogger,
  });

  await supervisor.start();
  assert.deepEqual(spawned, ["auth", "file", "gateway"]);
  assert.deepEqual(
    supervisor.getStatus().map(({ name, state }) => [name, state]),
    [["auth", "ready"], ["file", "ready"], ["gateway", "ready"]],
  );
  assert.equal(await supervisor.shutdown(0), 0);
});

test("startup readiness failure is reported and the gateway is not launched", async () => {
  const spawned = [];
  const supervisor = createServiceSupervisor({
    services: [
      { name: "auth", readyUrl: "http://auth/ready" },
      { name: "file", readyUrl: "http://file/ready" },
    ],
    gateway: { name: "gateway", readyUrl: "http://gateway/ready" },
    spawnChild: (service) => {
      spawned.push(service.name);
      return new FakeChild(spawned.length);
    },
    fetchImpl: async () => ({ ok: false, status: 503 }),
    config: fastConfig({ startupTimeoutMs: 5 }),
    logger: quietLogger,
  });

  await assert.rejects(supervisor.start(), /did not become ready/);
  supervisor.requestStop(new Error("startup failed"), 1);
  assert.equal(await supervisor.shutdown(1), 1);
  assert.deepEqual(spawned, ["auth", "file"]);
});

test("termination during startup cancels startup and shuts down started children", async () => {
  const spawned = [];
  const supervisor = createServiceSupervisor({
    services: [
      { name: "auth", readyUrl: "http://auth/ready" },
      { name: "file", readyUrl: "http://file/ready" },
    ],
    gateway: { name: "gateway", readyUrl: "http://gateway/ready" },
    spawnChild: (service) => {
      spawned.push(service.name);
      return new FakeChild(spawned.length);
    },
    fetchImpl: async () => ({ ok: false, status: 503 }),
    config: fastConfig({ startupTimeoutMs: 5000 }),
    logger: quietLogger,
  });

  const startPromise = supervisor.start();
  supervisor.requestStop(new Error("shutdown during startup"), 1);
  await assert.rejects(startPromise, /Startup cancelled during shutdown/);
  assert.equal(await supervisor.shutdown(1), 1);
  assert.deepEqual(spawned, ["auth", "file"]);
});

test("optional service readiness failure does not fail startup", async () => {
  const spawned = [];
  const supervisor = createServiceSupervisor({
    services: [{ name: "auth", readyUrl: "http://auth/ready", required: false }],
    gateway: { name: "gateway", readyUrl: "http://gateway/ready" },
    spawnChild: (service) => {
      spawned.push(service.name);
      return new FakeChild(spawned.length);
    },
    fetchImpl: async (url) => {
      if (url === "http://auth/ready") return { ok: false, status: 503 };
      return { ok: true, status: 200 };
    },
    config: fastConfig({ startupTimeoutMs: 5 }),
    logger: quietLogger,
  });

  await supervisor.start();
  assert.deepEqual(spawned, ["auth", "gateway"]);
  const status = supervisor.getStatus().find(({ name }) => name === "auth");
  assert.equal(status.state, "stopped");
  assert.equal(await supervisor.shutdown(0), 0);
});

test("unexpected runtime exit restarts a service and waits for readiness", async () => {
  const spawned = [];
  const childrenByName = new Map();
  const supervisor = createServiceSupervisor({
    services: [{ name: "auth", readyUrl: "http://auth/ready" }],
    gateway: { name: "gateway", readyUrl: "http://gateway/ready" },
    spawnChild: (service) => {
      const child = new FakeChild(spawned.length + 1);
      spawned.push(service.name);
      childrenByName.set(service.name, [...(childrenByName.get(service.name) || []), child]);
      return child;
    },
    fetchImpl: async () => ({ ok: true, status: 200 }),
    config: fastConfig(),
    logger: quietLogger,
    delayImpl: async () => {},
  });

  await supervisor.start();
  childrenByName.get("auth")[0].emit("exit", 1, null);
  assert.equal(
    supervisor.getStatus().find(({ name }) => name === "auth").state,
    "restarting",
  );
  await waitFor(() => childrenByName.get("auth").length === 2);

  assert.equal(
    supervisor.getStatus().find(({ name }) => name === "auth").state,
    "ready",
  );
  assert.equal(await supervisor.shutdown(0), 0);
});

test("crash records exit code and restart reason before restarting", async () => {
  const childrenByName = new Map();
  let nextPid = 1;
  const supervisor = createServiceSupervisor({
    services: [{ name: "auth", readyUrl: "http://auth/ready" }],
    gateway: { name: "gateway", readyUrl: "http://gateway/ready" },
    spawnChild: (service) => {
      const child = new FakeChild(nextPid++);
      const list = childrenByName.get(service.name) || [];
      list.push(child);
      childrenByName.set(service.name, list);
      return child;
    },
    fetchImpl: async () => ({ ok: true, status: 200 }),
    config: fastConfig(),
    logger: quietLogger,
    delayImpl: async () => {},
  });

  await supervisor.start();
  childrenByName.get("auth")[0].emit("exit", 7, "SIGKILL");
  await waitFor(() => childrenByName.get("auth").length === 2);

  const status = supervisor.getStatus().find(({ name }) => name === "auth");
  assert.equal(status.state, "ready");
  assert.equal(status.lastRestart?.attempt, 1);
  assert.equal(status.lastRestart?.reason, "unexpected_exit");
  assert.equal(status.lastRestart?.exitCode, 7);
  assert.equal(status.lastRestart?.signal, "SIGKILL");
  assert.equal(await supervisor.shutdown(0), 0);
});

test("repeated readiness failures restart a degraded service", async () => {
  const childrenByName = new Map();
  const requestCounts = new Map();
  let nextPid = 1;
  const supervisor = createServiceSupervisor({
    services: [{ name: "auth", readyUrl: "http://auth/ready" }],
    gateway: { name: "gateway", readyUrl: "http://gateway/ready" },
    spawnChild: (service) => {
      const child = new FakeChild(nextPid++);
      const list = childrenByName.get(service.name) || [];
      list.push(child);
      childrenByName.set(service.name, list);
      return child;
    },
    fetchImpl: async (url) => {
      if (url !== "http://auth/ready") return { ok: true, status: 200 };
      const count = (requestCounts.get(url) || 0) + 1;
      requestCounts.set(url, count);
      return { ok: count !== 2, status: count === 2 ? 503 : 200 };
    },
    config: fastConfig({
      healthCheckIntervalMs: 15,
      healthFailureThreshold: 1,
    }),
    logger: quietLogger,
    delayImpl: async () => {},
  });

  await supervisor.start();
  await waitFor(() => childrenByName.get("auth").length === 2);
  assert.equal(
    supervisor.getStatus().find(({ name }) => name === "auth").state,
    "ready",
  );
  assert.equal(await supervisor.shutdown(0), 0);
});

test("restart exhaustion requests coordinated failure shutdown", async () => {
  const childrenByName = new Map();
  let nextPid = 1;
  const supervisor = createServiceSupervisor({
    services: [{ name: "auth", readyUrl: "http://auth/ready" }],
    gateway: { name: "gateway", readyUrl: "http://gateway/ready" },
    spawnChild: (service) => {
      const child = new FakeChild(nextPid++);
      const list = childrenByName.get(service.name) || [];
      list.push(child);
      childrenByName.set(service.name, list);
      return child;
    },
    fetchImpl: async () => ({ ok: true, status: 200 }),
    config: fastConfig({ maxRestartAttempts: 1 }),
    logger: quietLogger,
    delayImpl: async () => {},
  });

  await supervisor.start();
  childrenByName.get("auth")[0].emit("exit", 1, null);
  await waitFor(() => childrenByName.get("auth").length === 2);
  childrenByName.get("auth")[1].emit("exit", 1, null);

  const stop = await Promise.race([
    supervisor.waitForStop(),
    new Promise((_, reject) => setTimeout(() => reject(new Error("stop was not requested")), 500)),
  ]);
  assert.equal(stop.exitCode, 1);
  assert.equal(await supervisor.shutdown(0), 1);
});

test("repeated shutdown is idempotent and force-kills a child after grace expires", async () => {
  const children = [];
  const forceKilled = [];
  const supervisor = createServiceSupervisor({
    services: [{ name: "auth", readyUrl: "http://auth/ready" }],
    gateway: { name: "gateway", readyUrl: "http://gateway/ready" },
    spawnChild: () => {
      const child = new FakeChild(children.length + 1);
      child.kill = (signal) => {
        child.kills.push(signal);
        return true;
      };
      children.push(child);
      return child;
    },
    fetchImpl: async () => ({ ok: true, status: 200 }),
    config: fastConfig({ shutdownGraceMs: 5 }),
    logger: quietLogger,
    forceKill: async (target) => {
      forceKilled.push(target);
      target.emit("exit", 1, "SIGKILL");
    },
  });

  await supervisor.start();
  const firstShutdown = supervisor.shutdown(0);
  const secondShutdown = supervisor.shutdown(1);
  assert.equal(firstShutdown, secondShutdown);
  assert.equal(await firstShutdown, 0);
  const gracefulSignal = process.platform === "win32" ? "SIGBREAK" : "SIGTERM";
  assert.ok(children.every((child) => child.kills.includes(gracefulSignal)));
  assert.equal(forceKilled.length, 2);
});

test("Windows children receive SIGBREAK before targeted forced cleanup", async () => {
  let child;
  let detached;
  const supervisor = createServiceSupervisor({
    services: [{ name: "auth", readyUrl: "http://auth/ready" }],
    gateway: { name: "gateway", readyUrl: "http://gateway/ready" },
    spawnChild: (_service, options) => {
      detached = options.detached;
      child = new FakeChild(1);
      return child;
    },
    fetchImpl: async () => ({ ok: true, status: 200 }),
    config: fastConfig(),
    logger: quietLogger,
    platform: "win32",
  });

  await supervisor.start();
  await supervisor.shutdown(0);
  assert.equal(detached, true);
  assert.ok(child.kills.includes("SIGBREAK"));
});

test("shutdown fails if a child remains alive after forced termination", async () => {
  const supervisor = createServiceSupervisor({
    services: [{ name: "auth", readyUrl: "http://auth/ready" }],
    gateway: { name: "gateway", readyUrl: "http://gateway/ready" },
    spawnChild: (_service, options) => {
      const child = new FakeChild(1);
      child.kill = (signal) => {
        child.kills.push(signal);
        return true;
      };
      return child;
    },
    fetchImpl: async () => ({ ok: true, status: 200 }),
    config: fastConfig({ shutdownGraceMs: 1 }),
    logger: quietLogger,
    forceKill: async () => {},
  });

  await supervisor.start();
  assert.equal(await supervisor.shutdown(0), 1);
  assert.ok(supervisor.getStatus().every(({ state }) => state === "failed"));
});

const waitForProcessOutput = async (child, prefix) => {
  let output = "";
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${prefix}`)), 3000);
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
      const match = output.match(new RegExp(`${prefix}(\\d+)`));
      if (match) {
        clearTimeout(timeout);
        resolve(Number(match[1]));
      }
    });
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
};

const waitForPidExit = async (pid, timeoutMs = 3000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (process.platform === "win32") {
      const result = spawnSync(
        "tasklist",
        ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
        { encoding: "utf8", windowsHide: true },
      );
      if (!String(result.stdout || "").includes(String(pid))) return true;
    } else {
      try {
        process.kill(pid, 0);
      } catch (error) {
        if (error.code === "ESRCH") return true;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return false;
};

test("forced shutdown terminates a real child and its spawned grandchild", async () => {
  let realChild;
  const supervisor = createServiceSupervisor({
    services: [{ name: "auth", readyUrl: "http://auth/ready" }],
    gateway: { name: "gateway", readyUrl: "http://gateway/ready" },
    spawnChild: (service) => {
      if (service.name === "gateway") return new FakeChild(999);
      realChild = spawn(
        process.execPath,
        [
          "-e",
          [
            "const { spawn } = require('node:child_process');",
            "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
            "process.stdout.write('GRANDCHILD=' + grandchild.pid);",
            "process.on('SIGTERM', () => {});",
            "process.on('SIGBREAK', () => {});",
            "setInterval(() => {}, 1000);",
          ].join(" "),
        ],
        {
          detached: true,
          stdio: ["ignore", "pipe", "ignore"],
          windowsHide: true,
        },
      );
      return realChild;
    },
    fetchImpl: async () => ({ ok: true, status: 200 }),
    config: fastConfig({ shutdownGraceMs: 20 }),
    logger: quietLogger,
  });

  await supervisor.start();
  const grandchildPid = await waitForProcessOutput(realChild, "GRANDCHILD=");

  assert.equal(await supervisor.shutdown(0), 0);
  assert.equal(await waitForPidExit(realChild.pid), true);
  assert.equal(await waitForPidExit(grandchildPid), true);
});
