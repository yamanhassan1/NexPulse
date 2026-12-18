import "dotenv/config";
import express from "express";
import { randomUUID } from "node:crypto";
import http from "node:http";
import { Server } from "socket.io";
import { spawn } from "node-pty";
import { connectDb, disconnectDb, isDbReady } from "./config/db.js";
import { createPtyEnvironment } from "./ptyEnvironment.js";
import { createWorkspaceSyncManager } from "./workspaceSync.js";
import {
  containerNameForSocket,
  createContainerArgs,
  inspectContainerRuntime,
  inspectManagedContainers,
  listManagedContainers,
  normalizeTerminalShell,
  prepareWorkspaceMount,
  readContainerResourceConfig,
  resolveTerminalNetwork,
  stopContainer,
} from "./dockerExecutor.js";
import { createErrorHandler } from "../../../shared/src/http/errorHandler.js";
import { isValidObjectId } from "../../../shared/src/http/controllerHelpers.js";
import {
  assertInternalSecret,
  internalAuth,
  internalHeaders,
  listenHost,
} from "../../../shared/src/http/internalAuth.js";
import {
  configureServerTimeouts,
  setupGracefulShutdown,
} from "../../../shared/src/http/gracefulShutdown.js";
import redis, { closeRedis, isRedisReady } from "../../../shared/src/redis/redis.js";
import { withDistributedLock } from "../../../shared/src/redis/distributedLock.js";
import {
  createTerminalReservationManager,
  readTerminalGovernanceConfig,
  TerminalCapacityError,
  TerminalRateLimitError,
  TerminalReservationLostError,
} from "./terminalGovernance.js";
import { createTerminalSessionTimers } from "./sessionTimers.js";
import { createSessionRegistry } from "./sessionRegistry.js";
import {
  PROJECT_EVENTS_CHANNEL,
  parseProjectEvent,
  projectRoom,
} from "./projectEvents.js";

const port = process.env.PORT || 8005;
const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const instanceId = randomUUID();
const INSTANCE_KEY = `nexpulse:terminal:instance:${instanceId}`;
const INSTANCE_TTL_MS = 30000;
const terminalConfig = readTerminalGovernanceConfig();
const containerResources = readContainerResourceConfig();
const reservationManager = createTerminalReservationManager({
  client: redis,
  isAvailable: isRedisReady,
});
const RESERVATION_RENEW_FAILURE_LIMIT = 2;
resolveTerminalNetwork();
let containerRuntimeReady = false;
let containerRuntimeError = "Terminal container runtime is unavailable";

const allowedOrigins = (() => {
  const configured = (process.env.FRONTEND_URL || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (process.env.NODE_ENV !== "production") {
    configured.push("http://localhost:5173", "http://localhost:5174");
  }
  const alternates = configured
    .map((origin) => {
      if (origin.includes("//localhost")) return origin.replace("//localhost", "//127.0.0.1");
      if (origin.includes("//127.0.0.1")) return origin.replace("//127.0.0.1", "//localhost");
      return null;
    })
    .filter(Boolean);
  return [...new Set([...configured, ...alternates])];
})();

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "64kb" }));

app.use((req, _res, next) => {
  req.requestId = req.get("x-request-id") || "";
  next();
});

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "terminal",
    db: isDbReady() ? "ready" : "unavailable",
    redis: isRedisReady() ? "ready" : "unavailable",
    container: containerRuntimeReady ? "ready" : "unavailable",
  });
});

app.get("/ready", (_req, res) => {
  const ready = isDbReady() && isRedisReady() && containerRuntimeReady;
  res.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "not_ready",
    db: isDbReady() ? "ready" : "unavailable",
    redis: isRedisReady() ? "ready" : "unavailable",
    container: containerRuntimeReady ? "ready" : containerRuntimeError,
  });
});

// Only the gateway may talk to internal HTTP endpoints.
app.use(internalAuth);

app.get("/metrics", async (_req, res) => {
  const activeSessions = sessions.size();
  const containerStats = await inspectManagedContainers();
  let usersWithSessions = 0;
  let maxSessionsPerUser = 0;
  const counts = new Map();
  for (const session of sessions.values()) {
    counts.set(session.userId, (counts.get(session.userId) || 0) + 1);
  }
  for (const count of counts.values()) {
    usersWithSessions += 1;
    maxSessionsPerUser = Math.max(maxSessionsPerUser, count);
  }
  res.json({
    service: "terminal",
    activeSessions,
    activeContainers: containerStats.length,
    usersWithSessions,
    maxSessionsPerUser,
    reservedContainerLimits: {
      cpuMillicoresPerSession: containerResources.cpuMillicores,
      memoryMbPerSession: containerResources.memoryMb,
      pidsPerSession: containerResources.pidsLimit,
    },
    governanceLimits: {
      maxSessionsPerUser: terminalConfig.maxSessionsPerUser,
      maxContainersPerUser: terminalConfig.maxContainersPerUser,
      maxSessionsPerProject: terminalConfig.maxSessionsPerProject,
      maxSessionsTotal: terminalConfig.maxSessionsTotal,
      maxContainersTotal: terminalConfig.maxContainersTotal,
      maxCpuMillicoresPerUser: terminalConfig.maxCpuMillicoresPerUser,
      maxMemoryMbPerUser: terminalConfig.maxMemoryMbPerUser,
      maxPidsPerUser: terminalConfig.maxPidsPerUser,
      maxCpuMillicoresTotal: terminalConfig.maxCpuMillicoresTotal,
      maxMemoryMbTotal: terminalConfig.maxMemoryMbTotal,
      maxPidsTotal: terminalConfig.maxPidsTotal,
    },
    containerStats,
    ...terminalMetrics,
  });
});

app.post("/internal/terminal/projects/:projectId/sessions", async (req, res) => {
  const projectId = String(req.params.projectId || "");
  if (!isValidObjectId(projectId)) {
    return res.status(400).json({ message: "Invalid project id" });
  }

  const terminated = await terminateSessionsByProject(projectId);
  return res.json({ terminated });
});

async function terminateSessionsByProject(projectId) {
  const terminated = [];
  for (const socketId of sessions.findByProject(projectId)) {
    const session = sessions.get(socketId);
    if (!session) continue;
    await terminateSession(socketId, session, { revoked: true });
    terminated.push(socketId);
  }
  return terminated;
}

app.use((_req, res) => {
  res.status(404).json({ message: "Not found" });
});

app.use(createErrorHandler("terminal"));

assertInternalSecret("terminal");

const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  connectionStateRecovery: {
    maxDisconnectionDuration: terminalConfig.reconnectGraceMs,
    skipMiddlewares: false,
  },
  cors: {
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin.replace(/\/$/, ""))) {
        callback(null, true);
        return;
      }
      callback(new Error("Origin not allowed"));
    },
    credentials: true,
  },
});

// Cross-client workspace events: backend services publish project changes to
// Redis and this hub fans them out to clients subscribed to that project.
const projectEventSubscriber = redis.duplicate();
projectEventSubscriber.on("error", () => {});
projectEventSubscriber.on("message", (channel, message) => {
  if (channel !== PROJECT_EVENTS_CHANNEL) return;
  const event = parseProjectEvent(message);
  if (event) io.to(projectRoom(event.projectId)).emit("project:event", event);
});
void projectEventSubscriber
  .subscribe(PROJECT_EVENTS_CHANNEL)
  .catch((error) => console.warn(`[terminal-events] subscribe failed: ${error.message}`));

const sessions = createSessionRegistry();
const initializingSockets = new Set();const closingSockets = new WeakSet();
const terminalMetrics = {
  sessionCreated: 0,
  sessionTerminated: 0,
  creationFailures: 0,
  idleTerminations: 0,
  disconnectExpirations: 0,
  cleanupFailures: 0,
  limitViolations: {},
};

const sessionTimers = createTerminalSessionTimers({
  idleTimeoutMs: terminalConfig.idleTimeoutMs,
  reconnectGraceMs: terminalConfig.reconnectGraceMs,
  idleWarningMs: terminalConfig.idleWarningMs,
  onIdleWarning: (session) => {
    if (sessions.get(session.socketId) !== session) return;
    const socket = io.sockets.sockets.get(session.socketId);
    socket?.emit("terminal:idle-warning", {
      idleTimeoutMs: terminalConfig.idleTimeoutMs,
      message: "This terminal is approaching its idle timeout. Send input or output to keep it active.",
    });
  },
  onIdle: (session) => {
    terminalMetrics.idleTerminations += 1;
    if (sessions.get(session.socketId) !== session) return;
    const socket = io.sockets.sockets.get(session.socketId);
    if (socket?.connected) {
      const idleMinutes = Math.round(terminalConfig.idleTimeoutMs / 60000);
      send(socket, `\r\n\x1b[90m[terminal closed after ${idleMinutes} minutes without activity]\x1b[0m\r\n`);
      socket.emit("terminal:exit", {
        exitCode: 0,
        reason: "idle",
        idleTimeoutMs: terminalConfig.idleTimeoutMs,
      });
    }
    void terminateSession(session.socketId, session);
  },
  onDisconnectExpired: (session) => {
    if (sessions.get(session.socketId) === session) {
      terminalMetrics.disconnectExpirations += 1;
      void terminateSession(session.socketId, session);
    }
  },
});

const send = (socket, data) => {
  if (!socket.connected) return;
  socket.emit("terminal:data", String(data ?? ""));
};

const touchSession = (session) => sessionTimers.touch(session);

const normalizeCols = (cols) => {
  const value = Number(cols);
  if (!Number.isFinite(value)) return 80;
  return Math.max(20, Math.min(Math.floor(value), 500));
};

const normalizeRows = (rows) => {
  const value = Number(rows);
  if (!Number.isFinite(value)) return 30;
  return Math.max(5, Math.min(Math.floor(value), 200));
};

const parseSessionCookie = (cookieHeader = "") => {
  for (const part of String(cookieHeader).split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === "session") {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
};

// Authenticate every Socket.IO connection via gateway internal headers or Redis session cookie.
io.use(async (socket, next) => {
  const requestId = socket.handshake.headers["x-request-id"] || "unavailable";
  const rejectSocketAuth = (reason) => {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[terminal-socket-auth] requestId=${requestId} reason=${reason}`,
      );
    }
    next(
      new Error(
        reason === "session_store_unavailable"
          ? "Session store unavailable"
          : "Unauthorized",
      ),
    );
  };

  try {
    const secret = (process.env.INTERNAL_SECRET || "").trim();
    const headerSecret = socket.handshake.headers["x-internal-secret"];
    const headerUserId = socket.handshake.headers["x-user-id"];

    if (secret && headerSecret === secret && isValidObjectId(String(headerUserId || ""))) {
      socket.userId = String(headerUserId);
      return next();
    }

    const sessionId = parseSessionCookie(socket.handshake.headers.cookie);
    if (!sessionId || !SESSION_ID_RE.test(sessionId)) {
      return rejectSocketAuth("missing_or_invalid_session_cookie");
    }

    if (!isRedisReady()) {
      return rejectSocketAuth("session_store_unavailable");
    }

    const raw = await redis.get(`session-${sessionId}`);
    if (!raw) {
      return rejectSocketAuth("session_not_found");
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return rejectSocketAuth("invalid_session_record");
    }
    if (!parsed || !isValidObjectId(parsed._id)) {
      return rejectSocketAuth("invalid_session_record");
    }

    socket.userId = String(parsed._id);
    return next();
  } catch {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[terminal-socket-auth] requestId=${requestId} reason=session_validation_failed`,
      );
    }
    return next(new Error("Session validation failed"));
  }
});

const terminateSession = async (socketId, session, { revoked = false } = {}) => {
  if (!session || session.terminating) return;
  session.terminating = true;
  sessionTimers.clear(session);
  clearInterval(session.reservationTimer);
  clearTimeout(session.durationTimer);
  terminalMetrics.sessionTerminated += 1;
  try {
    session.ptyProcess.kill();
  } catch (error) {
    console.warn(
      `[terminal-session] PTY termination failed for session=${session.reservationId}: ${error.message}`,
    );
  }
  const containerStopped = await stopContainer(session.containerName);
  if (!containerStopped) {
    terminalMetrics.cleanupFailures += 1;
    console.error("[terminal-session] container cleanup failed for session=" + session.reservationId + " container=" + session.containerName);
  }
  try {
    await session.workspaceRelease?.();
  } catch (error) {
    terminalMetrics.cleanupFailures += 1;
    console.error(`[terminal-session] workspace cleanup failed: ${error.message}`);
  }
  if (sessions.get(socketId) === session) sessions.delete(socketId);
  try {
    await session.reservation?.release();
  } catch (error) {
    console.error(`[terminal-session] reservation release failed: ${error.message}`);
  }
  if (revoked) {
    io.to(socketId).emit("terminal:access-revoked", {
      message: "Project access is no longer available. This terminal session was stopped.",
    });
  }
};

const workspaceManager = createWorkspaceSyncManager({
  io,
  withWorkspaceLock: (key, fn) =>
    withDistributedLock(
      { key: `nexpulse:terminal:workspace-lock:${key}`, ttlMs: 15000, waitTimeoutMs: 10000 },
      fn,
    ),
  onAccessRevoked: async ({ sockets }) => {
    for (const socketId of sockets) {
      const session = sessions.get(socketId);
      if (session) await terminateSession(socketId, session, { revoked: true });
    }
  },
});

io.on("connection", (socket) => {
  console.log(`terminal connected ${socket.id} (user=${socket.userId})`);

  // Workspace synchronization subscription. Project access is re-checked
  // against the project service; a socket only receives its own projects.
  socket.on("project:subscribe", async (projectId, acknowledge) => {
    const id = String(projectId || "");
    if (!isValidObjectId(id) || !isValidObjectId(socket.userId)) {
      acknowledge?.({ subscribed: false, reason: "invalid" });
      return;
    }
    try {
      const response = await fetch(
        `${process.env.PROJECT_SERVICE_URL || "http://localhost:8002"}/${id}`,
        {
          headers: {
            "x-user-id": String(socket.userId),
            ...internalHeaders(),
          },
        },
      );
      if (!response.ok) {
        acknowledge?.({ subscribed: false, reason: "forbidden" });
        return;
      }
      socket.join(projectRoom(id));
      acknowledge?.({ subscribed: true });
    } catch {
      acknowledge?.({ subscribed: false, reason: "unavailable" });
    }
  });

  socket.on("project:unsubscribe", (projectId) => {
    socket.leave(projectRoom(String(projectId || "")));
  });

  socket.on("terminal:resume", async (acknowledge) => {
    const session = sessions.get(socket.id);
    if (
      closingSockets.has(socket) ||
      !session ||
      session.terminating ||
      session.userId !== socket.userId
    ) {
      acknowledge?.({ resumed: false });
      return;
    }
    if (!sessionTimers.resume(session)) {
      await terminateSession(socket.id, session);
      acknowledge?.({ resumed: false });
      return;
    }

    socket.emit("terminal:ready", {
      cols: session.cols,
      rows: session.rows,
      cwd: session.cwd,
      shell: session.shell,
      resumed: true,
    });
    acknowledge?.({ resumed: true });
  });

  socket.on("terminal:init", async (arg1, arg2, arg3, arg4) => {
    if (initializingSockets.has(socket.id) || closingSockets.has(socket)) return;
    initializingSockets.add(socket.id);
    let workspaceRelease;
    let reservation;
    let containerName;
    let ptyProcess;
    let storedSession;
    try {
      const payload =
        arg1 && typeof arg1 === "object"
          ? arg1
          : { projectId: arg1, cols: arg3 ?? 80, rows: arg4 ?? 30 };

      const projectId = String(payload.projectId || "");
      const userId = socket.userId;

      if (!isValidObjectId(projectId) || !isValidObjectId(userId)) {
        throw new Error("Valid projectId and authenticated session are required");
      }

      const existingSession = sessions.get(socket.id);
      if (existingSession) {
        if (
          existingSession.projectId === projectId &&
          existingSession.userId === userId &&
          !existingSession.terminating
        ) {
          touchSession(existingSession);
          socket.emit("terminal:ready", {
            cols: existingSession.cols,
            rows: existingSession.rows,
            cwd: existingSession.cwd,
            shell: existingSession.shell,
          });
          return;
        }
        await terminateSession(socket.id, existingSession);
      }

      const cols = normalizeCols(payload.cols);
      const rows = normalizeRows(payload.rows);
      const shell = normalizeTerminalShell(payload.shell);
      containerName = containerNameForSocket(socket.id);
      const reservationId = randomUUID();
      reservation = await reservationManager.reserve({
        userId,
        projectId,
        reservationId,
        containerName,
        instanceId,
        maxSessionsPerUser: terminalConfig.maxSessionsPerUser,
        maxSessionsTotal: terminalConfig.maxSessionsTotal,
        maxContainersPerUser: terminalConfig.maxContainersPerUser,
        maxContainersTotal: terminalConfig.maxContainersTotal,
        maxSessionsPerProject: terminalConfig.maxSessionsPerProject,
        maxCpuMillicoresPerUser: terminalConfig.maxCpuMillicoresPerUser,
        maxMemoryMbPerUser: terminalConfig.maxMemoryMbPerUser,
        maxPidsPerUser: terminalConfig.maxPidsPerUser,
        maxCpuMillicoresTotal: terminalConfig.maxCpuMillicoresTotal,
        maxMemoryMbTotal: terminalConfig.maxMemoryMbTotal,
        maxPidsTotal: terminalConfig.maxPidsTotal,
        maxCpuMillicoresPerProject: terminalConfig.maxCpuMillicoresPerProject,
        terminalCreationLimit: terminalConfig.terminalCreationLimit,
        terminalCreationWindowMs: terminalConfig.terminalCreationWindowMs,
        hostCreationLimit: terminalConfig.hostCreationLimit,
        hostCreationWindowMs: terminalConfig.hostCreationWindowMs,
        cpuMillicores: containerResources.cpuMillicores,
        memoryMb: containerResources.memoryMb,
        pids: containerResources.pidsLimit,
        leaseMs: terminalConfig.reservationLeaseMs,
      });
      if (closingSockets.has(socket)) throw new Error("Terminal session was closed");
      const workspaceSession = await workspaceManager.acquire({
        projectId,
        userId,
        socketId: socket.id,
      });
      workspaceRelease = workspaceSession.release;
      if (closingSockets.has(socket)) throw new Error("Terminal session was closed");
      await prepareWorkspaceMount(workspaceSession.root);
      if (closingSockets.has(socket)) throw new Error("Terminal session was closed");
      ptyProcess = spawn("docker", createContainerArgs({
        root: workspaceSession.root,
        name: containerName,
        projectId,
        userId,
        reservationId,
        instanceId,
        shell,
      }), {
        name: "xterm-256color",
        cols,
        rows,
        cwd: workspaceSession.root,
        env: createPtyEnvironment(),
      });

      ptyProcess.onData((data) => {
        const session = sessions.get(socket.id);
        if (session?.ptyProcess === ptyProcess && !session.terminating) {
          touchSession(session);
        }
        send(socket, data);
      });

      ptyProcess.onExit(({ exitCode }) => {
        const session = sessions.get(socket.id);
        if (session?.ptyProcess !== ptyProcess || session.terminating) return;

        send(socket, `\r\n\x1b[90m[shell exited: ${exitCode}]\x1b[0m\r\n`);
        void terminateSession(socket.id, session);
        socket.emit("terminal:exit", { exitCode });
      });

      storedSession = {
        socketId: socket.id,
        projectId,
        userId,
        cwd: workspaceSession.cwd,
        cols,
        rows,
        shell,
        ptyProcess,
        containerName,
        workspaceRelease,
        reservation,
        reservationId: reservation.reservationId,
        reservationRenewFailures: 0,
        reservationRenewing: false,
        reservationTimer: null,
        idleTimer: null,
        idleWarningTimer: null,
        disconnectTimer: null,
        durationTimer: null,
        disconnectedAt: null,
        terminating: false,
      };
      sessions.set(socket.id, storedSession);
      storedSession.durationTimer = setTimeout(() => {
        if (sessions.get(socket.id) === storedSession && !storedSession.terminating) {
          send(socket, "\r\n\x1b[90m[terminal closed after the maximum session duration]\x1b[0m\r\n");
          socket.emit("terminal:exit", {
            exitCode: 0,
            reason: "max-duration",
            maxSessionDurationMs: terminalConfig.maxSessionDurationMs,
          });
          void terminateSession(socket.id, storedSession);
        }
      }, terminalConfig.maxSessionDurationMs);
      storedSession.durationTimer.unref?.();
      terminalMetrics.sessionCreated += 1;
      storedSession.reservationTimer = setInterval(async () => {
        if (storedSession.terminating || storedSession.reservationRenewing) return;
        storedSession.reservationRenewing = true;
        try {
          await storedSession.reservation.renew();
          storedSession.reservationRenewFailures = 0;
        } catch (error) {
          if (error instanceof TerminalReservationLostError) {
            console.error("[terminal-session] reservation lease is no longer valid");
            void terminateSession(socket.id, storedSession);
            return;
          }
          storedSession.reservationRenewFailures += 1;
          console.error(
            `[terminal-session] reservation renewal failed (${storedSession.reservationRenewFailures}/${RESERVATION_RENEW_FAILURE_LIMIT})`,
          );
          if (storedSession.reservationRenewFailures >= RESERVATION_RENEW_FAILURE_LIMIT) {
            send(socket, "\r\n\x1b[31m[terminal capacity reservation was lost; session stopped]\x1b[0m\r\n");
            void terminateSession(socket.id, storedSession);
          }
        } finally {
          storedSession.reservationRenewing = false;
        }
      }, Math.max(1000, Math.floor(terminalConfig.reservationLeaseMs / 3)));
      storedSession.reservationTimer.unref?.();
      touchSession(storedSession);
      socket.emit("terminal:ready", { cols, rows, cwd: workspaceSession.cwd, shell });
    } catch (error) {
      if (storedSession) {
        await terminateSession(socket.id, storedSession);
      } else {
        try {
          ptyProcess?.kill();
        } catch {
          console.warn(`[terminal-session] failed to stop an incomplete PTY for socket=${socket.id}`);
        }
        if (containerName) await stopContainer(containerName);
        try {
          await workspaceRelease?.();
        } catch (cleanupError) {
          console.error(`[terminal-session] workspace rollback failed: ${cleanupError.message}`);
        }
        try {
          await reservation?.release();
        } catch (cleanupError) {
          console.error(`[terminal-session] reservation rollback failed: ${cleanupError.message}`);
        }
      }
      if (error instanceof TerminalCapacityError || error instanceof TerminalRateLimitError) {
        const key = `${error.name}:${error.scope || "unknown"}`;
        terminalMetrics.limitViolations[key] = (terminalMetrics.limitViolations[key] || 0) + 1;
      } else {
        terminalMetrics.creationFailures += 1;
      }
      console.error(`[terminal-session] init failed requestId=${socket.handshake.headers["x-request-id"] || "unavailable"}: ${error.message}`);
      send(socket, `\r\n\x1b[31m[shell error: ${error.message}]\x1b[0m\r\n`);
      socket.emit("terminal:error", {
        message: error.message,
        status: error.status || 500,
        scope: error.scope,
        retryAfterSec: error.retryAfterSec,
      });
    } finally {
      initializingSockets.delete(socket.id);
    }
  });

  socket.on("terminal:write", (payload) => {
    const session = sessions.get(socket.id);
    // Accept the raw string contract and the { data } envelope some clients send.
    const data =
      typeof payload === "string"
        ? payload
        : typeof payload?.data === "string"
          ? payload.data
          : null;
    if (process.env.NODE_ENV !== "production") {
      console.log(
        `[terminal-write] socket=${socket.id} session=${session ? "yes" : "no"} bytes=${data ? data.length : "invalid"}`,
      );
    }
    if (!session || session.terminating) return;
    // xterm paste and keyboard input are small; reject oversized frames before
    // they reach the PTY or keep a single client from monopolizing the service.
    if (!data || data.length > 64 * 1024) return;
    touchSession(session);
    session.ptyProcess.write(data);
  });

  socket.on("terminal:resize", (cols, rows) => {
    const session = sessions.get(socket.id);
    if (!session || session.terminating) return;
    const nextCols = Number(cols);
    const nextRows = Number(rows);
    if (!Number.isFinite(nextCols) || !Number.isFinite(nextRows)) return;
    session.ptyProcess.resize(normalizeCols(nextCols), normalizeRows(nextRows));
  });

  socket.on("terminal:close", (arg1, arg2) => {
    // Clients may send a payload object (sessionId) instead of an ack callback.
    const acknowledge =
      typeof arg1 === "function" ? arg1 : typeof arg2 === "function" ? arg2 : null;
    closingSockets.add(socket);
    const session = sessions.get(socket.id);
    if (session) {
      if (session.userId !== socket.userId) {
        acknowledge?.({ closed: false, reason: "unauthorized" });
        return;
      }
      void terminateSession(socket.id, session);
    }
    acknowledge?.();
  });

  socket.on("disconnect", () => {
    console.log(`terminal disconnected ${socket.id}`);
    const session = sessions.get(socket.id);
    if (!session || session.terminating) return;
    sessionTimers.disconnect(session);
  });
});

const server = httpServer.listen(port, listenHost(), () => {
  connectDb();
  console.log(`terminal service running at ${listenHost()}:${port}`);
});

inspectContainerRuntime()
  .then(() => {
    containerRuntimeReady = true;
    containerRuntimeError = "";
    console.log("[terminal-container] Docker sandbox is ready");
  })
  .catch((error) => {
    containerRuntimeReady = false;
    containerRuntimeError = error.message;
    console.error(`[terminal-container] sandbox unavailable: ${error.message}`);
  });

const refreshInstanceHeartbeatAndRecover = async () => {
  if (!isRedisReady()) return;
  try {
    await redis.set(INSTANCE_KEY, "1", "PX", INSTANCE_TTL_MS);
    const activeReservationIds = new Set(
      [...sessions.values()].map((s) => s.reservationId).filter(Boolean),
    );
    const recovered = await reservationManager.recover({
      instanceId,
      activeReservationIds,
      listContainers: listManagedContainers,
      stopContainer,
    });
    if (recovered.releasedReservations || recovered.stoppedContainers) {
      console.log(
        `[terminal-recovery] released=${recovered.releasedReservations} stoppedContainers=${recovered.stoppedContainers}`,
      );
    }
  } catch (error) {
    console.warn(`[terminal-recovery] sweep failed: ${error.message}`);
  }
};

const heartbeatTimer = setInterval(() => {
  if (isRedisReady()) {
    redis.set(INSTANCE_KEY, "1", "PX", INSTANCE_TTL_MS).catch(() => {});
  }
}, Math.floor(INSTANCE_TTL_MS / 3));
heartbeatTimer.unref?.();

const ORPHAN_SWEEP_INTERVAL_MS = Number(process.env.NEXPULSE_TERMINAL_ORPHAN_SWEEP_MS || 30000);
const orphanSweepTimer = setInterval(() => {
  void refreshInstanceHeartbeatAndRecover();
}, Math.max(1000, ORPHAN_SWEEP_INTERVAL_MS));
orphanSweepTimer.unref?.();

redis.on("ready", () => {
  void refreshInstanceHeartbeatAndRecover();
});
if (isRedisReady()) {
  void refreshInstanceHeartbeatAndRecover();
}

configureServerTimeouts(server);
setupGracefulShutdown({
  label: "terminal",
  server,
  onShutdown: async () => {
    clearInterval(heartbeatTimer);
    clearInterval(orphanSweepTimer);
    await Promise.all(
      [...sessions.entries()].map(([socketId, session]) =>
        terminateSession(socketId, session),
      ),
    );
    if (isRedisReady()) {
      await redis.del(INSTANCE_KEY).catch(() => {});
    }
    await workspaceManager.close();
    try {
      await projectEventSubscriber.unsubscribe(PROJECT_EVENTS_CHANNEL);
    } catch {
      /* best effort */
    }
    projectEventSubscriber.disconnect();
    await Promise.allSettled([disconnectDb(), closeRedis()]);
  },
});
