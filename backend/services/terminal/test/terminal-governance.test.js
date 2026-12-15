import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import {
  createTerminalReservationManager,
  readTerminalGovernanceConfig,
  TerminalCapacityError,
  TerminalRateLimitError,
  TerminalReservationLostError,
  TerminalReservationUnavailableError,
} from "../src/terminalGovernance.js";

const requireShared = createRequire(
  path.resolve(import.meta.dirname, "../../../shared/package.json"),
);
const Redis = requireShared("ioredis");

const userId = "64a000000000000000000001";
const userIdB = "64a000000000000000000009";
const reservationId = "7e5df28c-981a-4b79-9f2d-caa6ce0491ad";
const projectId = "64a000000000000000000002";
const projectIdB = "64a000000000000000000003";

test("terminal governance config defaults to approved limits and bounded timeouts", () => {
  assert.deepEqual(readTerminalGovernanceConfig({}), {
    maxSessionsPerUser: 3,
    maxSessionsTotal: 8,
    maxContainersPerUser: 3,
    maxContainersTotal: 8,
    idleTimeoutMs: 1800000,
    reconnectGraceMs: 300000,
    reservationLeaseMs: 120000,
    maxSessionsPerProject: 3,
    maxCpuMillicoresPerUser: 6000,
    maxMemoryMbPerUser: 3072,
    maxPidsPerUser: 768,
    maxCpuMillicoresTotal: 16000,
    maxMemoryMbTotal: 8192,
    maxPidsTotal: 2048,
    maxCpuMillicoresPerProject: 6000,
    terminalCreationLimit: 10,
    terminalCreationWindowMs: 60000,
    hostCreationLimit: 30,
    hostCreationWindowMs: 60000,
    maxSessionDurationMs: 14400000,
    idleWarningMs: 300000,
  });
  assert.throws(
    () => readTerminalGovernanceConfig({ NEXPULSE_TERMINAL_MAX_SESSIONS_TOTAL: "0" }),
    /NEXPULSE_TERMINAL_MAX_SESSIONS_TOTAL/,
  );
});

test("reservation uses one atomic Redis script and releases idempotently", async () => {
  const calls = [];
  const manager = createTerminalReservationManager({
    client: {
      async eval(script, keyCount, ...args) {
        calls.push({ script, keyCount, args });
        return script.includes("zremrangebyscore") ? [1, "reserved"] : 1;
      },
    },
    isAvailable: () => true,
    keyPrefix: "test-terminal",
  });

  const reservation = await manager.reserve({
    userId,
    projectId,
    reservationId,
    maxSessionsPerUser: 3,
    maxSessionsTotal: 8,
    maxSessionsPerProject: 3,
    maxCpuMillicoresPerUser: 6000,
    maxMemoryMbPerUser: 3072,
    maxPidsPerUser: 768,
    maxCpuMillicoresTotal: 16000,
    maxMemoryMbTotal: 8192,
    maxPidsTotal: 2048,
    maxCpuMillicoresPerProject: 6000,
    terminalCreationLimit: 10,
    terminalCreationWindowMs: 60000,
    leaseMs: 120000,
  });
  await reservation.renew();
  await reservation.release();
  await reservation.release();

  assert.equal(calls.length, 3);
  assert.ok(calls[0].script.includes("zcard"));
  assert.equal(calls[0].keyCount, 10);
  assert.deepEqual(calls[0].args.slice(0, 3), [
    `test-terminal:reservation:${reservationId}`,
    `test-terminal:reservations:user:${userId}`,
    "test-terminal:reservations:all",
  ]);
  assert.ok(calls[1].script.includes("pexpire"));
  assert.equal(calls[1].keyCount, 4);
  assert.ok(calls[2].script.includes("zrem"));
  assert.equal(calls[2].keyCount, 8);
});

test("reservation rejects per-user, host, resource, and rate limits with meaningful errors", async () => {
  for (const [scope, error] of [
    ["user_limit", TerminalCapacityError],
    ["host_limit", TerminalCapacityError],
    ["project_limit", TerminalCapacityError],
    ["user_container_limit", TerminalCapacityError],
    ["host_container_limit", TerminalCapacityError],
    ["cpu_limit", TerminalCapacityError],
    ["memory_limit", TerminalCapacityError],
    ["pids_limit", TerminalCapacityError],
    ["creation_rate_limit", TerminalRateLimitError],
    ["host_creation_rate_limit", TerminalRateLimitError],
  ]) {
    const manager = createTerminalReservationManager({
      client: { eval: async () => [0, scope] },
      isAvailable: () => true,
    });
    await assert.rejects(
      manager.reserve({
        userId,
        projectId,
        reservationId,
        maxSessionsPerUser: 3,
        maxSessionsTotal: 8,
        leaseMs: 120000,
      }),
      error,
    );
  }
});

test("reservation operations fail closed when Redis is unavailable or a lease is lost", async () => {
  const unavailable = createTerminalReservationManager({
    client: { eval: async () => [1, "reserved"] },
    isAvailable: () => false,
  });
  await assert.rejects(
    unavailable.reserve({
      userId,
      projectId,
      reservationId,
      maxSessionsPerUser: 3,
      maxSessionsTotal: 8,
      leaseMs: 120000,
    }),
    TerminalReservationUnavailableError,
  );

  let evalCount = 0;
  const manager = createTerminalReservationManager({
    client: {
      eval: async () => {
        evalCount += 1;
        return evalCount === 1 ? [1, "reserved"] : 0;
      },
    },
    isAvailable: () => true,
  });
  const reservation = await manager.reserve({
    userId,
    projectId,
    reservationId,
    maxSessionsPerUser: 3,
    maxSessionsTotal: 8,
    leaseMs: 120000,
  });
  await assert.rejects(reservation.renew(), TerminalReservationLostError);
});

// Real Redis integration tests covering concurrency, container failure rollback,
// termination release, rate limits, and crash/restart recovery.
async function withTestRedis(fn) {
  const keyPrefix = `nexpulse:test:gov:${crypto.randomUUID()}`;
  const client = new Redis(process.env.REDIS_URL || "redis://127.0.0.1:6379", {
    connectTimeout: 2000,
    maxRetriesPerRequest: 1,
    lazyConnect: true,
  });
  try {
    await client.connect();
    await fn(client, keyPrefix);
  } finally {
    try {
      const keys = await client.keys(`${keyPrefix}:*`);
      if (keys.length) await client.del(...keys);
    } catch {
      /* ignore cleanup errors */
    }
    client.disconnect();
  }
}

test("Redis integration: user session, host session, concurrent last-slot competition, failure rollback & termination release", async (t) => {
  let redisReachable = true;
  await withTestRedis(async (client, keyPrefix) => {
    const manager = createTerminalReservationManager({
      client,
      isAvailable: () => client.status === "ready",
      keyPrefix,
    });

    // 1. User reaches session limit (maxSessionsPerUser = 2)
    const r1 = await manager.reserve({
      userId,
      projectId,
      maxSessionsPerUser: 2,
      maxSessionsTotal: 4,
      maxSessionsPerProject: 4,
      leaseMs: 60000,
    });
    const r2 = await manager.reserve({
      userId,
      projectId: projectIdB,
      maxSessionsPerUser: 2,
      maxSessionsTotal: 4,
      maxSessionsPerProject: 4,
      leaseMs: 60000,
    });
    await assert.rejects(
      manager.reserve({
        userId,
        projectId,
        maxSessionsPerUser: 2,
        maxSessionsTotal: 4,
        maxSessionsPerProject: 4,
        leaseMs: 60000,
      }),
      (err) => err instanceof TerminalCapacityError && err.scope === "user",
    );

    // 2. Host reaches session limit (maxSessionsTotal = 4 across users)
    const r3 = await manager.reserve({
      userId: userIdB,
      projectId,
      maxSessionsPerUser: 3,
      maxSessionsTotal: 4,
      maxSessionsPerProject: 4,
      leaseMs: 60000,
    });

    // 3. Concurrent requests compete for the 1 remaining host slot (slot 4 of 4)
    const competitors = Array.from({ length: 6 }, (_, i) =>
      manager.reserve({
        userId: userIdB,
        projectId: i % 2 === 0 ? projectId : projectIdB,
        maxSessionsPerUser: 5,
        maxSessionsTotal: 4,
        maxSessionsPerProject: 5,
        leaseMs: 60000,
      }),
    );
    const settled = await Promise.allSettled(competitors);
    const won = settled.filter((s) => s.status === "fulfilled");
    const lost = settled.filter((s) => s.status === "rejected");
    assert.equal(won.length, 1, "Exactly 1 concurrent caller may win the last slot");
    assert.equal(lost.length, 5);

    // 4. Container creation fails after reservation -> release restores capacity
    const winner = won[0].value;
    await winner.release();

    // 5. Container termination releases reservation -> another user can now reserve
    await r1.release();
    const rAfterRelease = await manager.reserve({
      userId,
      projectId,
      maxSessionsPerUser: 2,
      maxSessionsTotal: 4,
      maxSessionsPerProject: 4,
      leaseMs: 60000,
    });
    assert.ok(rAfterRelease.reservationId);

    await Promise.all([r2.release(), r3.release(), rAfterRelease.release()]);
  }).catch((err) => {
    if (err?.code === "ECONNREFUSED" || err?.message?.includes("ECONNREFUSED")) {
      redisReachable = false;
      t.skip("Local Redis unavailable for integration test");
      return;
    }
    throw err;
  });
  if (!redisReachable) return;
});

test("Redis integration: host-wide creation rate limit and crash recovery across instances", async (t) => {
  await withTestRedis(async (client, keyPrefix) => {
    const manager = createTerminalReservationManager({
      client,
      isAvailable: () => client.status === "ready",
      keyPrefix,
    });

    // Host creation rate limit = 2 across distinct users
    const a1 = await manager.reserve({
      userId,
      projectId,
      hostCreationLimit: 2,
      hostCreationWindowMs: 60000,
      terminalCreationLimit: 10,
      leaseMs: 60000,
    });
    const b1 = await manager.reserve({
      userId: userIdB,
      projectId: projectIdB,
      hostCreationLimit: 2,
      hostCreationWindowMs: 60000,
      terminalCreationLimit: 10,
      leaseMs: 60000,
    });
    await assert.rejects(
      manager.reserve({
        userId: userIdB,
        projectId: projectIdB,
        hostCreationLimit: 2,
        hostCreationWindowMs: 60000,
        terminalCreationLimit: 10,
        leaseMs: 60000,
      }),
      (err) => err instanceof TerminalRateLimitError && err.scope === "host",
    );
    await Promise.all([a1.release(), b1.release()]);

    // Service restart / crash recovery test:
    // Dead instance left a reservation + running container; live instance B has its own active reservation.
    const deadInstanceId = "dead-instance-1";
    const liveInstanceId = "live-instance-2";
    const restartedInstanceId = "restarted-instance-3";

    await client.set(`${keyPrefix}:instance:${liveInstanceId}`, "1", "PX", 30000);

    const deadRes = await manager.reserve({
      userId,
      projectId,
      containerName: "nexpulse-terminal-dead1",
      instanceId: deadInstanceId,
      hostCreationLimit: 20,
      leaseMs: 60000,
    });
    const liveRes = await manager.reserve({
      userId: userIdB,
      projectId: projectIdB,
      containerName: "nexpulse-terminal-live2",
      instanceId: liveInstanceId,
      hostCreationLimit: 20,
      leaseMs: 60000,
    });

    const stopped = [];
    const recovery = await manager.recover({
      instanceId: restartedInstanceId,
      activeReservationIds: new Set(),
      listContainers: async () => [
        { name: "nexpulse-terminal-dead1", reservationId: deadRes.reservationId, instanceId: deadInstanceId },
        { name: "nexpulse-terminal-live2", reservationId: liveRes.reservationId, instanceId: liveInstanceId },
        { name: "nexpulse-terminal-orphan3", reservationId: "00000000-0000-4000-8000-000000000000", instanceId: "" },
      ],
      stopContainer: async (name) => { stopped.push(name); return true; },
    });

    assert.equal(recovery.releasedReservations, 1);
    assert.deepEqual(stopped.sort(), ["nexpulse-terminal-dead1", "nexpulse-terminal-orphan3"]);
    assert.equal(await client.zcard(`${keyPrefix}:reservations:all`), 1, "Only liveInstanceId reservation remains");

    await liveRes.release();
  }).catch((err) => {
    if (err?.code === "ECONNREFUSED" || err?.message?.includes("ECONNREFUSED")) {
      t.skip("Local Redis unavailable for integration test");
      return;
    }
    throw err;
  });
});
test("terminal recovery releases stale reservations when container cleanup fails", async () => {
  const manager = createTerminalReservationManager({
    client: {
      async hgetall() {
        return { stale: JSON.stringify({ userId, projectId, containerName: "nexpulse-terminal-stale1", instanceId: "dead-instance-1" }) };
      },
      async exists() {
        return 0;
      },
      async eval() {
        return 1;
      },
    },
    isAvailable: () => true,
    keyPrefix: "test-terminal-recover",
  });

  const recovery = await manager.recover({
    instanceId: "live-instance-9",
    activeReservationIds: new Set(),
    listContainers: async () => [
      { name: "nexpulse-terminal-stale1", reservationId: "stale-reservation", instanceId: "dead-instance-1" },
    ],
    stopContainer: async () => false,
    logger: { warn() {} },
  });

  assert.equal(recovery.releasedReservations, 1);
  assert.ok(recovery.failedStops >= 1);
});