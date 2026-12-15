import { execFile } from "node:child_process";
import { promisify } from "node:util";

const runSystemCommand = promisify(execFile);

const readPositiveInteger = (env, name, fallback, maximum) => {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0 || value > maximum) {
    throw new Error(`${name} must be an integer between 1 and ${maximum}`);
  }
  return value;
};

export const readSupervisorConfig = (env = process.env) => {
  const restartMaxDelayMs = readPositiveInteger(
    env,
    "NEXPULSE_RESTART_MAX_DELAY_MS",
    10000,
    300000,
  );
  const restartBaseDelayMs = readPositiveInteger(
    env,
    "NEXPULSE_RESTART_BASE_DELAY_MS",
    Math.min(500, restartMaxDelayMs),
    restartMaxDelayMs,
  );

  const maxRestartAttemptsRaw = env.NEXPULSE_RESTART_MAX_ATTEMPTS;
  const maxRestartAttempts =
    maxRestartAttemptsRaw === undefined || maxRestartAttemptsRaw === ""
      ? 3
      : Number(maxRestartAttemptsRaw);
  if (
    !Number.isSafeInteger(maxRestartAttempts) ||
    maxRestartAttempts < 0 ||
    maxRestartAttempts > 20
  ) {
    throw new Error("NEXPULSE_RESTART_MAX_ATTEMPTS must be an integer between 0 and 20");
  }

  return {
    startupTimeoutMs: readPositiveInteger(env, "NEXPULSE_STARTUP_TIMEOUT_MS", 15000, 300000),
    startupPollIntervalMs: readPositiveInteger(
      env,
      "NEXPULSE_STARTUP_POLL_INTERVAL_MS",
      250,
      10000,
    ),
    healthCheckIntervalMs: readPositiveInteger(
      env,
      "NEXPULSE_HEALTH_CHECK_INTERVAL_MS",
      5000,
      300000,
    ),
    healthFailureThreshold: readPositiveInteger(
      env,
      "NEXPULSE_HEALTH_FAILURE_THRESHOLD",
      3,
      20,
    ),
    maxRestartAttempts,
    restartBaseDelayMs,
    restartMaxDelayMs,
    restartStabilityMs: readPositiveInteger(
      env,
      "NEXPULSE_RESTART_STABILITY_MS",
      60000,
      3600000,
    ),
    shutdownGraceMs: readPositiveInteger(
      env,
      "NEXPULSE_SHUTDOWN_GRACE_MS",
      10000,
      300000,
    ),
  };
};

export const restartDelayMs = ({ attempt, baseMs, maxMs, random = Math.random }) => {
  const exponent = Math.min(Math.max(attempt - 1, 0), 30);
  const cappedDelay = Math.min(maxMs, baseMs * 2 ** exponent);
  return Math.min(maxMs, Math.round(cappedDelay * (0.8 + random() * 0.4)));
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const createServiceSupervisor = ({
  services,
  gateway,
  spawnChild,
  fetchImpl = fetch,
  config = readSupervisorConfig(),
  logger = console,
  platform = process.platform,
  random = Math.random,
  delayImpl = delay,
  forceKill = async (child, targetPlatform) => {
    if (targetPlatform !== "win32" && Number.isInteger(child.pid)) {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") {
          logger.warn(`[start-all] forced process-group cleanup failed for pid ${child.pid}`);
        }
      }
    }

    try {
      child.kill("SIGKILL");
    } catch {
      // The process may already have exited.
    }

    if (targetPlatform === "win32" && Number.isInteger(child.pid)) {
      try {
        await runSystemCommand(
          "taskkill",
          ["/PID", String(child.pid), "/T", "/F"],
          { timeout: 5000, windowsHide: true },
        );
      } catch (error) {
        if (!/not found|no running instance/i.test(String(error?.stderr || ""))) {
          logger.warn(`[start-all] forced process-tree cleanup failed for pid ${child.pid}`);
        }
      }
    }
  },
}) => {
  const records = new Map();
  const restartAttempts = new Map();
  const restartTasks = new Map();
  const timers = new Set();
  const restartDelayTimers = new Map();
  let stopping = false;
  let shutdownPromise = null;
  let stopRequest = null;
  let resolveStopRequest;

  const stopRequested = new Promise((resolve) => {
    resolveStopRequest = resolve;
  });

  const requestStop = (reason, exitCode = 0) => {
    if (stopRequest) return;
    stopRequest = { reason, exitCode };
    stopping = true;
    clearTimers();
    resolveStopRequest(stopRequest);
  };

  const clearTimers = () => {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    for (const [timer, resolve] of restartDelayTimers) {
      clearTimeout(timer);
      resolve();
    }
    restartDelayTimers.clear();
  };

  const waitRestartDelay = (ms) => {
    if (delayImpl !== delay) return delayImpl(ms);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        restartDelayTimers.delete(timer);
        resolve();
      }, ms);
      restartDelayTimers.set(timer, resolve);
    });
  };

  const waitForExit = async (record, timeoutMs) =>
    new Promise((resolve) => {
      if (record.exit) {
        resolve(true);
        return;
      }
      const timer = setTimeout(() => resolve(false), timeoutMs);
      record.exitPromise.then(() => {
        clearTimeout(timer);
        resolve(true);
      });
    });

  const stopOne = async (record) => {
    if (record.exit) return true;
    record.state = "stopping";
    try {
      record.child.kill(platform === "win32" ? "SIGBREAK" : "SIGTERM");
    } catch (error) {
      logger.warn(`[${record.service.name}] graceful termination failed: ${error.message}`);
    }

    if (await waitForExit(record, config.shutdownGraceMs)) return true;
    logger.error(`[${record.service.name}] did not stop within the shutdown grace period`);
    await forceKill(record.child, platform);
    const exited = await waitForExit(record, Math.min(config.startupPollIntervalMs * 4, 2000));
    if (!exited) {
      record.state = "failed";
      logger.error(`[${record.service.name}] remains alive after forced termination`);
    }
    return exited;
  };

  const shutdown = (exitCode = 0) => {
    if (shutdownPromise) return shutdownPromise;
    stopping = true;
    clearTimers();
    shutdownPromise = (async () => {
      const current = [...records.values()]
        .filter((record) => !record.exit)
        .reverse();
      const results = await Promise.all(current.map(stopOne));
      if (results.some((stopped) => !stopped)) return 1;
      return stopRequest?.exitCode ?? exitCode;
    })();
    return shutdownPromise;
  };

  const spawnRecord = (service) => {
    if (stopping) throw new Error("Cannot start services while shutdown is in progress");

    const child = spawnChild(service, { detached: true });
    let resolveExit;
    const record = {
      service,
      child,
      state: "starting",
      ready: false,
      wasReady: false,
      healthFailures: 0,
      lastExit: null,
      lastRestart: null,
      exit: null,
      exitPromise: new Promise((resolve) => {
        resolveExit = resolve;
      }),
    };
    records.set(service.name, record);

    const finish = (exit) => {
      if (record.exit) return;
      record.exit = exit;
      record.ready = false;
      record.state = "stopped";
      record.lastExit = exit;
      resolveExit(exit);
      if (!stopping && record.wasReady) {
        logger.warn(
          `[${service.name}] exited unexpectedly (code=${exit.code ?? "unknown"}, signal=${exit.signal || "none"})`,
        );
        void restartService(service);
      }
    };

    child.once("error", (error) => finish({ error, code: null, signal: null }));
    child.once("exit", (code, signal) => finish({ code, signal, error: null }));
    return record;
  };

  const waitUntilReady = async (record) => {
    const deadline = Date.now() + config.startupTimeoutMs;
    let lastStatus = "no response";
    while (Date.now() < deadline) {
      if (stopping) throw new Error("Startup cancelled during shutdown");
      if (record.exit) {
        record.state = "failed";
        throw new Error(
          `${record.service.name} exited before readiness (code=${record.exit.code ?? "unknown"})`,
        );
      }

      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        Math.min(config.startupPollIntervalMs * 2, 2000),
      );
      let response;
      try {
        response = await fetchImpl(record.service.readyUrl, {
          signal: controller.signal,
        });
      } catch {
        lastStatus = "no response";
      } finally {
        clearTimeout(timeout);
      }

      if (record.exit) {
        record.state = "failed";
        throw new Error(
          `${record.service.name} exited while its readiness check was completing`,
        );
      }
      if (response?.ok) {
        record.ready = true;
        record.wasReady = true;
        record.state = "ready";
        record.healthFailures = 0;
        monitorHealth(record);
        return;
      }
      if (response) lastStatus = `HTTP ${response.status}`;

      await delayImpl(config.startupPollIntervalMs);
    }
    record.state = "failed";
    throw new Error(
      `${record.service.name} did not become ready at ${record.service.readyUrl} within ${config.startupTimeoutMs}ms (${lastStatus})`,
    );
  };

  const monitorHealth = (record) => {
    const timer = setTimeout(async () => {
      timers.delete(timer);
      if (stopping || record.exit || records.get(record.service.name) !== record) return;

      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        Math.min(config.healthCheckIntervalMs * 2, 2000),
      );
      try {
        const response = await fetchImpl(record.service.readyUrl, {
          signal: controller.signal,
        });
        record.healthFailures = response.ok ? 0 : record.healthFailures + 1;
      } catch {
        record.healthFailures += 1;
      } finally {
        clearTimeout(timeout);
      }

      if (stopping || record.exit || records.get(record.service.name) !== record) return;
      if (record.healthFailures >= config.healthFailureThreshold) {
        record.state = "degraded";
        logger.error(
          `[${record.service.name}] readiness failed ${record.healthFailures} consecutive checks; restarting service`,
        );
        void stopOne(record).then((stopped) => {
          if (!stopped && !stopping) {
            requestStop(new Error(`${record.service.name} could not be stopped for restart`), 1);
          }
        });
        return;
      }
      monitorHealth(record);
    }, config.healthCheckIntervalMs);
    timers.add(timer);
  };

  const restartService = (service) => {
    if (stopping) return Promise.resolve();
    const existing = restartTasks.get(service.name);
    if (existing) return existing;

    const task = (async () => {
      while (!stopping) {
        const current = records.get(service.name);
        if (current) current.state = "restarting";
        const attempt = (restartAttempts.get(service.name) || 0) + 1;
        if (attempt > config.maxRestartAttempts) {
          if (current) current.state = "failed";
          const error = new Error(
            `${service.name} exhausted ${config.maxRestartAttempts} restart attempts`,
          );
          logger.error(`[start-all] ${error.message}`);
          requestStop(error, 1);
          return;
        }
        restartAttempts.set(service.name, attempt);

        const cooldownMs = restartDelayMs({
          attempt,
          baseMs: config.restartBaseDelayMs,
          maxMs: config.restartMaxDelayMs,
          random,
        });
        logger.warn(
          `[${service.name}] restarting (${attempt}/${config.maxRestartAttempts}) after ${cooldownMs}ms`,
        );
        await waitRestartDelay(cooldownMs);
        if (stopping) return;

        let record;
        const crashExit = current?.lastExit ?? null;
        try {
          record = spawnRecord(service);
          await waitUntilReady(record);
          record.lastRestart = {
            attempt,
            reason: "unexpected_exit",
            exitCode: crashExit?.code ?? null,
            signal: crashExit?.signal ?? null,
            at: Date.now(),
          };
          logger.info(`[${service.name}] restart ${attempt} is ready`);
          const stabilityTimer = setTimeout(() => {
            timers.delete(stabilityTimer);
            if (records.get(service.name) === record && record.ready) {
              restartAttempts.set(service.name, 0);
            }
          }, config.restartStabilityMs);
          timers.add(stabilityTimer);
          return;
        } catch (error) {
          logger.warn(`[${service.name}] restart ${attempt} failed: ${error.message}`);
          if (record && !record.exit) {
            const stopped = await stopOne(record);
            if (!stopped) {
              requestStop(new Error(`${service.name} could not be stopped before retry`), 1);
              return;
            }
          }
        }
      }
    })().finally(() => {
      restartTasks.delete(service.name);
      const current = records.get(service.name);
      if (
        !stopping &&
        current?.exit &&
        current.wasReady &&
        (restartAttempts.get(service.name) || 0) < config.maxRestartAttempts
      ) {
        void restartService(service);
      }
    });

    restartTasks.set(service.name, task);
    return task;
  };

  const start = async () => {
    const serviceRecords = services.map(spawnRecord);
    await Promise.all(
      serviceRecords.map(async (record) => {
        const required = record.service.required !== false;
        try {
          await waitUntilReady(record);
        } catch (error) {
          if (required) throw error;
          record.state = "failed";
          logger.warn(
            `[${record.service.name}] optional service failed to start: ${error.message}`,
          );
          const stopped = await stopOne(record);
          if (!stopped) {
            logger.error(
              `[${record.service.name}] optional service could not be stopped for cleanup`,
            );
          }
        }
      }),
    );

    const gatewayRecord = spawnRecord(gateway);
    await waitUntilReady(gatewayRecord);
  };

  return {
    start,
    shutdown,
    requestStop,
    waitForStop: () => stopRequested,
    getStatus: () =>
      [...records.values()].map(({ service, state, exit, lastExit, lastRestart }) => ({
        name: service.name,
        state,
        exit,
        lastExit: lastExit ?? null,
        lastRestart: lastRestart ?? null,
      })),
  };
};
