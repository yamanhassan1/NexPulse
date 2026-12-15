import crypto from "node:crypto";

const RESERVE_LUA = `
local marker = KEYS[1]
local userIndex = KEYS[2]
local hostIndex = KEYS[3]
local projectIndex = KEYS[4]
local userResources = KEYS[5]
local hostResources = KEYS[6]
local projectResources = KEYS[7]
local creationIndex = KEYS[8]
local hostCreationIndex = KEYS[9]
local metaHash = KEYS[10]

local reservationId = ARGV[1]
local ttlMs = tonumber(ARGV[2])
local userLimit = tonumber(ARGV[3])
local hostLimit = tonumber(ARGV[4])
local projectLimit = tonumber(ARGV[5])
local cpuMillicores = tonumber(ARGV[6])
local memoryMb = tonumber(ARGV[7])
local pids = tonumber(ARGV[8])
local userCpuLimit = tonumber(ARGV[9])
local userMemoryLimit = tonumber(ARGV[10])
local userPidsLimit = tonumber(ARGV[11])
local hostCpuLimit = tonumber(ARGV[12])
local hostMemoryLimit = tonumber(ARGV[13])
local hostPidsLimit = tonumber(ARGV[14])
local projectCpuLimit = tonumber(ARGV[15])
local creationLimit = tonumber(ARGV[16])
local creationWindowMs = tonumber(ARGV[17])
local hostCreationLimit = tonumber(ARGV[18])
local hostCreationWindowMs = tonumber(ARGV[19])
local userContainerLimit = tonumber(ARGV[20])
local hostContainerLimit = tonumber(ARGV[21])
local metaValue = ARGV[22]

if redis.call("exists", marker) == 1 then
  return {0, "duplicate"}
end

local time = redis.call("time")
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)

redis.call("zremrangebyscore", userIndex, "-inf", now)
redis.call("zremrangebyscore", hostIndex, "-inf", now)
redis.call("zremrangebyscore", projectIndex, "-inf", now)
redis.call("zremrangebyscore", creationIndex, "-inf", now - creationWindowMs)
redis.call("zremrangebyscore", hostCreationIndex, "-inf", now - hostCreationWindowMs)

local userCount = redis.call("zcard", userIndex)
local hostCount = redis.call("zcard", hostIndex)
local projectCount = redis.call("zcard", projectIndex)

if userCount >= userLimit then
  return {0, "user_limit"}
end
if userCount >= userContainerLimit then
  return {0, "user_container_limit"}
end
if hostCount >= hostLimit then
  return {0, "host_limit"}
end
if hostCount >= hostContainerLimit then
  return {0, "host_container_limit"}
end
if projectCount >= projectLimit then
  return {0, "project_limit"}
end
if redis.call("zcard", creationIndex) >= creationLimit then
  return {0, "creation_rate_limit"}
end
if redis.call("zcard", hostCreationIndex) >= hostCreationLimit then
  return {0, "host_creation_rate_limit"}
end

local function sumResources(hashKey, indexKey)
  local cpu = 0
  local memory = 0
  local processes = 0
  for _, reservationKey in ipairs(redis.call("hkeys", hashKey)) do
    if indexKey and redis.call("zscore", indexKey, reservationKey) == false then
      redis.call("hdel", hashKey, reservationKey)
    else
      local value = redis.call("hget", hashKey, reservationKey) or "0,0,0"
      local fields = {}
      for field in string.gmatch(value, "[^,]+") do table.insert(fields, field) end
      cpu = cpu + tonumber(fields[1] or 0)
      memory = memory + tonumber(fields[2] or 0)
      processes = processes + tonumber(fields[3] or 0)
    end
  end
  return cpu, memory, processes
end

local uCpu, uMemory, uPids = sumResources(userResources, userIndex)
local hCpu, hMemory, hPids = sumResources(hostResources, hostIndex)
local pCpu = select(1, sumResources(projectResources, projectIndex))

if uCpu + cpuMillicores > userCpuLimit or hCpu + cpuMillicores > hostCpuLimit or pCpu + cpuMillicores > projectCpuLimit then
  return {0, "cpu_limit"}
end
if uMemory + memoryMb > userMemoryLimit or hMemory + memoryMb > hostMemoryLimit then
  return {0, "memory_limit"}
end
if uPids + pids > userPidsLimit or hPids + pids > hostPidsLimit then
  return {0, "pids_limit"}
end

redis.call("set", marker, reservationId, "PX", ttlMs)
local expiresAt = now + ttlMs
redis.call("zadd", userIndex, expiresAt, reservationId)
redis.call("zadd", hostIndex, expiresAt, reservationId)
redis.call("zadd", projectIndex, expiresAt, reservationId)
redis.call("hset", userResources, reservationId, cpuMillicores .. "," .. memoryMb .. "," .. pids)
redis.call("hset", hostResources, reservationId, cpuMillicores .. "," .. memoryMb .. "," .. pids)
redis.call("hset", projectResources, reservationId, cpuMillicores .. "," .. memoryMb .. "," .. pids)
redis.call("hset", metaHash, reservationId, metaValue)
redis.call("zadd", creationIndex, now, reservationId)
redis.call("pexpire", creationIndex, creationWindowMs)
redis.call("zadd", hostCreationIndex, now, reservationId)
redis.call("pexpire", hostCreationIndex, hostCreationWindowMs)
return {1, "reserved"}
`;

const RENEW_LUA = `
if redis.call("get", KEYS[1]) ~= ARGV[1] then
  return 0
end
local ttlMs = tonumber(ARGV[2])
local time = redis.call("time")
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
redis.call("pexpire", KEYS[1], ttlMs)
redis.call("zadd", KEYS[2], now + ttlMs, ARGV[1])
redis.call("zadd", KEYS[3], now + ttlMs, ARGV[1])
redis.call("zadd", KEYS[4], now + ttlMs, ARGV[1])
return 1
`;

const RELEASE_LUA = `
local owner = redis.call("get", KEYS[1])
if owner == ARGV[1] then
  redis.call("del", KEYS[1])
end
redis.call("zrem", KEYS[2], ARGV[1])
redis.call("zrem", KEYS[3], ARGV[1])
redis.call("zrem", KEYS[4], ARGV[1])
redis.call("hdel", KEYS[5], ARGV[1])
redis.call("hdel", KEYS[6], ARGV[1])
redis.call("hdel", KEYS[7], ARGV[1])
redis.call("hdel", KEYS[8], ARGV[1])
return 1
`;

const readBoundedInteger = (env, name, fallback, minimum, maximum) => {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return value;
};

export const readTerminalGovernanceConfig = (env = process.env) => ({
  maxSessionsPerUser: readBoundedInteger(
    env,
    "NEXPULSE_TERMINAL_MAX_SESSIONS_PER_USER",
    3,
    1,
    100,
  ),
  maxSessionsTotal: readBoundedInteger(
    env,
    "NEXPULSE_TERMINAL_MAX_SESSIONS_TOTAL",
    8,
    1,
    1000,
  ),
  maxContainersPerUser: readBoundedInteger(
    env,
    "NEXPULSE_TERMINAL_MAX_CONTAINERS_PER_USER",
    3,
    1,
    100,
  ),
  maxContainersTotal: readBoundedInteger(
    env,
    "NEXPULSE_TERMINAL_MAX_CONTAINERS_TOTAL",
    8,
    1,
    1000,
  ),
  idleTimeoutMs: readBoundedInteger(
    env,
    "NEXPULSE_TERMINAL_IDLE_TIMEOUT_MS",
    30 * 60 * 1000,
    1000,
    24 * 60 * 60 * 1000,
  ),
  reconnectGraceMs: readBoundedInteger(
    env,
    "NEXPULSE_TERMINAL_RECONNECT_GRACE_MS",
    5 * 60 * 1000,
    1000,
    30 * 60 * 1000,
  ),
  reservationLeaseMs: readBoundedInteger(
    env,
    "NEXPULSE_TERMINAL_RESERVATION_LEASE_MS",
    2 * 60 * 1000,
    30000,
    10 * 60 * 1000,
  ),
  maxSessionsPerProject: readBoundedInteger(env, "NEXPULSE_TERMINAL_MAX_SESSIONS_PER_PROJECT", 3, 1, 100),
  maxCpuMillicoresPerUser: readBoundedInteger(env, "NEXPULSE_TERMINAL_MAX_CPU_MILLICORES_PER_USER", 6000, 100, 100000),
  maxMemoryMbPerUser: readBoundedInteger(env, "NEXPULSE_TERMINAL_MAX_MEMORY_MB_PER_USER", 3072, 128, 1048576),
  maxPidsPerUser: readBoundedInteger(env, "NEXPULSE_TERMINAL_MAX_PIDS_PER_USER", 768, 16, 100000),
  maxCpuMillicoresTotal: readBoundedInteger(env, "NEXPULSE_TERMINAL_MAX_CPU_MILLICORES_TOTAL", 16000, 100, 1000000),
  maxMemoryMbTotal: readBoundedInteger(env, "NEXPULSE_TERMINAL_MAX_MEMORY_MB_TOTAL", 8192, 128, 10485760),
  maxPidsTotal: readBoundedInteger(env, "NEXPULSE_TERMINAL_MAX_PIDS_TOTAL", 2048, 16, 1000000),
  maxCpuMillicoresPerProject: readBoundedInteger(env, "NEXPULSE_TERMINAL_MAX_CPU_MILLICORES_PER_PROJECT", 6000, 100, 100000),
  terminalCreationLimit: readBoundedInteger(env, "NEXPULSE_TERMINAL_CREATION_LIMIT", 10, 1, 1000),
  terminalCreationWindowMs: readBoundedInteger(env, "NEXPULSE_TERMINAL_CREATION_WINDOW_MS", 60000, 1000, 3600000),
  hostCreationLimit: readBoundedInteger(env, "NEXPULSE_TERMINAL_HOST_CREATION_LIMIT", 30, 1, 5000),
  hostCreationWindowMs: readBoundedInteger(env, "NEXPULSE_TERMINAL_HOST_CREATION_WINDOW_MS", 60000, 1000, 3600000),
  maxSessionDurationMs: readBoundedInteger(env, "NEXPULSE_TERMINAL_MAX_SESSION_DURATION_MS", 4 * 60 * 60 * 1000, 60000, 24 * 60 * 60 * 1000),
  idleWarningMs: readBoundedInteger(env, "NEXPULSE_TERMINAL_IDLE_WARNING_MS", 5 * 60 * 1000, 1000, 60 * 60 * 1000),
});

const CAPACITY_MESSAGES = {
  user: "The per-user terminal session limit has been reached.",
  host: "Terminal capacity is currently full.",
  project: "The per-project terminal session limit has been reached.",
  user_container: "The per-user terminal container limit has been reached.",
  host_container: "Host terminal container capacity is currently full.",
  cpu: "Terminal CPU allocation budget has been reached.",
  memory: "Terminal memory allocation budget has been reached.",
  pids: "Terminal process count budget has been reached.",
};

export class TerminalCapacityError extends Error {
  constructor(scope, customMessage) {
    super(customMessage || CAPACITY_MESSAGES[scope] || CAPACITY_MESSAGES.host);
    this.name = "TerminalCapacityError";
    this.scope = scope;
    this.status = 429;
  }
}

export class TerminalRateLimitError extends Error {
  constructor(scope = "user", retryAfterSec = 60) {
    super(
      scope === "host"
        ? "Host terminal creation rate limit exceeded. Please wait before opening another terminal."
        : "Too many terminal sessions created recently. Please wait a moment.",
    );
    this.name = "TerminalRateLimitError";
    this.scope = scope;
    this.retryAfterSec = retryAfterSec;
    this.status = 429;
  }
}

export class TerminalReservationUnavailableError extends Error {
  constructor() {
    super("Terminal session capacity could not be verified.");
    this.name = "TerminalReservationUnavailableError";
    this.status = 503;
  }
}

export class TerminalReservationLostError extends TerminalReservationUnavailableError {
  constructor() {
    super();
    this.name = "TerminalReservationLostError";
    this.message = "Terminal session capacity reservation was lost.";
  }
}

export const createTerminalReservationManager = ({
  client,
  isAvailable,
  keyPrefix = "nexpulse:terminal",
} = {}) => {
  const run = async (script, keys, args) => {
    if (!client || typeof isAvailable !== "function" || !isAvailable()) {
      throw new TerminalReservationUnavailableError();
    }
    try {
      return await client.eval(script, keys.length, ...keys, ...args.map(String));
    } catch {
      throw new TerminalReservationUnavailableError();
    }
  };

  const keysFor = ({ reservationId, userId, projectId }) => ({
    marker: `${keyPrefix}:reservation:${reservationId}`,
    userIndex: `${keyPrefix}:reservations:user:${userId}`,
    hostIndex: `${keyPrefix}:reservations:all`,
    projectIndex: `${keyPrefix}:reservations:project:${projectId}`,
    userResources: `${keyPrefix}:resources:user:${userId}`,
    hostResources: `${keyPrefix}:resources:all`,
    projectResources: `${keyPrefix}:resources:project:${projectId}`,
    creationIndex: `${keyPrefix}:creations:user:${userId}`,
    hostCreationIndex: `${keyPrefix}:creations:all`,
    metaHash: `${keyPrefix}:meta`,
  });

  const reserve = async ({
    userId,
    projectId,
    reservationId = crypto.randomUUID(),
    containerName = "",
    instanceId = "",
    maxSessionsPerUser = 3,
    maxSessionsTotal = 8,
    maxContainersPerUser = maxSessionsPerUser,
    maxContainersTotal = maxSessionsTotal,
    maxSessionsPerProject = 3,
    maxCpuMillicoresPerUser = 6000,
    maxMemoryMbPerUser = 3072,
    maxPidsPerUser = 768,
    maxCpuMillicoresTotal = 16000,
    maxMemoryMbTotal = 8192,
    maxPidsTotal = 2048,
    maxCpuMillicoresPerProject = 6000,
    terminalCreationLimit = 10,
    terminalCreationWindowMs = 60000,
    hostCreationLimit = 30,
    hostCreationWindowMs = 60000,
    cpuMillicores = 2000,
    memoryMb = 1024,
    pids = 256,
    leaseMs,
  }) => {
    if (!/^[a-f0-9]{24}$/i.test(String(userId || ""))) {
      throw new Error("A validated user is required for terminal reservation.");
    }
    if (!/^[a-f0-9-]{36}$/i.test(String(reservationId || ""))) {
      throw new Error("A valid terminal reservation id is required.");
    }
    if (!/^[a-f0-9]{24}$/i.test(String(projectId || ""))) {
      throw new Error("A validated project is required for terminal reservation.");
    }

    const k = keysFor({ reservationId, userId, projectId });
    const keys = [
      k.marker,
      k.userIndex,
      k.hostIndex,
      k.projectIndex,
      k.userResources,
      k.hostResources,
      k.projectResources,
      k.creationIndex,
      k.hostCreationIndex,
      k.metaHash,
    ];
    const metaValue = JSON.stringify({
      userId: String(userId),
      projectId: String(projectId),
      containerName: String(containerName || ""),
      instanceId: String(instanceId || ""),
    });
    const result = await run(RESERVE_LUA, keys, [
      reservationId,
      leaseMs,
      maxSessionsPerUser,
      maxSessionsTotal,
      maxSessionsPerProject,
      cpuMillicores,
      memoryMb,
      pids,
      maxCpuMillicoresPerUser,
      maxMemoryMbPerUser,
      maxPidsPerUser,
      maxCpuMillicoresTotal,
      maxMemoryMbTotal,
      maxPidsTotal,
      maxCpuMillicoresPerProject,
      terminalCreationLimit,
      terminalCreationWindowMs,
      hostCreationLimit,
      hostCreationWindowMs,
      maxContainersPerUser,
      maxContainersTotal,
      metaValue,
    ]);

    const reason = result?.[1];
    if (Number(result?.[0]) !== 1) {
      if (reason === "user_limit") throw new TerminalCapacityError("user");
      if (reason === "host_limit") throw new TerminalCapacityError("host");
      if (reason === "project_limit") throw new TerminalCapacityError("project");
      if (reason === "user_container_limit") throw new TerminalCapacityError("user_container");
      if (reason === "host_container_limit") throw new TerminalCapacityError("host_container");
      if (reason === "cpu_limit") throw new TerminalCapacityError("cpu");
      if (reason === "memory_limit") throw new TerminalCapacityError("memory");
      if (reason === "pids_limit") throw new TerminalCapacityError("pids");
      if (reason === "creation_rate_limit") {
        throw new TerminalRateLimitError("user", Math.max(1, Math.ceil(terminalCreationWindowMs / 1000)));
      }
      if (reason === "host_creation_rate_limit") {
        throw new TerminalRateLimitError("host", Math.max(1, Math.ceil(hostCreationWindowMs / 1000)));
      }
      throw new TerminalReservationUnavailableError();
    }

    let released = false;
    let releasePromise;
    return {
      reservationId,
      renew: async () => {
        if (released) throw new TerminalReservationLostError();
        const renewed = await run(RENEW_LUA, [
          k.marker,
          k.userIndex,
          k.hostIndex,
          k.projectIndex,
        ], [reservationId, leaseMs]);
        if (Number(renewed) !== 1) throw new TerminalReservationLostError();
      },
      release: async () => {
        if (released) return;
        if (!releasePromise) {
          releasePromise = run(RELEASE_LUA, [
            k.marker,
            k.userIndex,
            k.hostIndex,
            k.projectIndex,
            k.userResources,
            k.hostResources,
            k.projectResources,
            k.metaHash,
          ], [reservationId])
            .then(() => {
              released = true;
            })
            .finally(() => {
              releasePromise = undefined;
            });
        }
        await releasePromise;
      },
    };
  };

  /**
   * Reconcile orphaned Redis reservations and Docker containers after a crash or restart.
   * Only touches reservations/containers whose owning instance has no live heartbeat.
   */
  const recover = async ({
    instanceId = "",
    activeReservationIds = new Set(),
    listContainers = async () => [],
    stopContainer = async () => {},
    logger = console,
  } = {}) => {
    if (!client || typeof isAvailable !== "function" || !isAvailable()) {
      return { releasedReservations: 0, stoppedContainers: 0 };
    }

    const metaHash = `${keyPrefix}:meta`;
    const hostIndex = `${keyPrefix}:reservations:all`;
    const hostResources = `${keyPrefix}:resources:all`;

    let releasedReservations = 0;
    let stoppedContainers = 0;
    let failedStops = 0;
    const stoppedNames = new Set();

    const metaEntries = await client.hgetall(metaHash).catch(() => ({}));
    const containers = await listContainers().catch(() => []);
    const runningByName = new Map(containers.map((c) => [c.name, c]));

    const instanceAliveCache = new Map();
    const isInstanceAlive = async (ownerInstanceId) => {
      if (!ownerInstanceId) return false;
      if (ownerInstanceId === instanceId) return true;
      if (!instanceAliveCache.has(ownerInstanceId)) {
        const alive = await client.exists(`${keyPrefix}:instance:${ownerInstanceId}`).catch(() => 0);
        instanceAliveCache.set(ownerInstanceId, alive === 1);
      }
      return instanceAliveCache.get(ownerInstanceId);
    };

    for (const [reservationId, rawMeta] of Object.entries(metaEntries || {})) {
      if (activeReservationIds.has(reservationId)) continue;

      let meta = {};
      try {
        meta = JSON.parse(rawMeta);
      } catch {
        meta = {};
      }

      const markerExists = await client.exists(`${keyPrefix}:reservation:${reservationId}`).catch(() => 0);
      const ownerAlive = await isInstanceAlive(meta.instanceId);

      // Keep reservations owned by other live instances while their marker is valid.
      if (markerExists === 1 && ownerAlive) continue;

      if (meta.containerName && runningByName.has(meta.containerName) && !stoppedNames.has(meta.containerName)) {
        let stopped = false;
        try {
          stopped = await stopContainer(meta.containerName);
        } catch {
          stopped = false;
        }
        if (stopped) {
          stoppedNames.add(meta.containerName);
          stoppedContainers += 1;
        } else {
          failedStops += 1;
        }
      }

      if (meta.userId && meta.projectId) {
        const k = keysFor({ reservationId, userId: meta.userId, projectId: meta.projectId });
        await run(RELEASE_LUA, [
          k.marker,
          k.userIndex,
          k.hostIndex,
          k.projectIndex,
          k.userResources,
          k.hostResources,
          k.projectResources,
          k.metaHash,
        ], [reservationId]).catch(() => {});
      } else {
        await client.zrem(hostIndex, reservationId).catch(() => {});
        await client.hdel(hostResources, reservationId, metaHash).catch(() => {});
        await client.hdel(metaHash, reservationId).catch(() => {});
      }
      releasedReservations += 1;
    }

    // Stop any managed Docker containers whose Redis reservation marker no longer exists.
    for (const container of containers) {
      if (!container.name || stoppedNames.has(container.name)) continue;
      if (container.reservationId && activeReservationIds.has(container.reservationId)) continue;
      const ownerAlive = await isInstanceAlive(container.instanceId);
      const markerExists = container.reservationId
        ? await client.exists(`${keyPrefix}:reservation:${container.reservationId}`).catch(() => 0)
        : 0;
      if (markerExists === 1 && ownerAlive) continue;

      let stopped = false;
      try {
        stopped = await stopContainer(container.name);
      } catch {
        stopped = false;
      }
      if (stopped) {
        stoppedNames.add(container.name);
        stoppedContainers += 1;
      } else {
        failedStops += 1;
      }
    }

    return { releasedReservations, stoppedContainers, failedStops };
  };

  return { reserve, recover };
};
