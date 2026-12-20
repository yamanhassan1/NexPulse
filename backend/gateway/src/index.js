import "dotenv/config";
import crypto from "node:crypto";
import http from "node:http";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import { protect } from "./middleware/protect.js";
import { getCurrentUser } from "./controllers/user.controller.js";
import { proxyWithHeader } from "./utils/proxyWithHeaders.js";
import { loginLimiter } from "./middleware/loginLimiter.js";
import { exportLimiter, importLimiter, writeLimiter } from "./middleware/writeLimiter.js";
import { csrfGuard } from "./middleware/csrfGuard.js";
import { createErrorHandler } from "../../shared/src/http/errorHandler.js";
import { internalHeaders } from "../../shared/src/http/internalAuth.js";
import { isValidObjectId } from "../../shared/src/http/controllerHelpers.js";
import {
  configureServerTimeouts,
  setupGracefulShutdown,
} from "../../shared/src/http/gracefulShutdown.js";
import redis, { closeRedis, isRedisReady } from "../../shared/src/redis/redis.js";
import { createObservabilityMiddleware } from "../../shared/src/http/observability.js";
import { isTerminalEnabled } from "../../shared/src/terminal/terminalAvailability.js";

const port = process.env.PORT || 8000;
// Render routes traffic to $PORT; the bind address stays configurable.
// 0.0.0.0 preserves the previous all-interfaces behavior of app.listen(port).
const host = (process.env.HOST || "0.0.0.0").trim();
const terminalEnabled = isTerminalEnabled();
const allowedOrigins = (() => {
  const configured = (process.env.FRONTEND_URL || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (process.env.NODE_ENV !== "production") {
    configured.push("http://localhost:5173", "http://localhost:5174");
  }

  // "localhost" and "127.0.0.1" are the same machine; accepting both avoids a
  // confusing 403 when a developer opens the other spelling.
  const alternates = configured
    .map((origin) => {
      if (origin.includes("//localhost")) return origin.replace("//localhost", "//127.0.0.1");
      if (origin.includes("//127.0.0.1")) return origin.replace("//127.0.0.1", "//localhost");
      return null;
    })
    .filter(Boolean);

  return [...new Set([...configured, ...alternates])];
})();
const authService = process.env.AUTH_SERVICE || "http://localhost:8001";
const projectService = process.env.PROJECT_SERVICE || "http://localhost:8002";
const fileService = process.env.FILE_SERVICE || "http://localhost:8003";
const aiService = process.env.AI_SERVICE || "http://localhost:8004";
const terminalService = process.env.TERMINAL_SERVICE || "http://127.0.0.1:8005";

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(createObservabilityMiddleware({ service: "gateway" }));

app.use((req, res, next) => {
  const incomingId = req.get("x-request-id");
  const requestId =
    incomingId && /^[A-Za-z0-9_-]{8,64}$/.test(incomingId)
      ? incomingId
      : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("X-Request-Id", requestId);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin.replace(/\/$/, ""))) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  }),
);

app.use(cookieParser());
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
app.use(csrfGuard({ allowedOrigins }));

app.use("/api/auth/login", loginLimiter);
app.use("/api/auth", express.json({ limit: "16kb" }), proxyWithHeader(authService));
app.use(
  "/api/project",
  protect,
  writeLimiter,
  express.json({ limit: "64kb" }),
  proxyWithHeader(projectService),
);
app.use("/api/file", protect, writeLimiter);
app.use("/api/file/export", exportLimiter);
app.use("/api/file/import", importLimiter);
app.use(
  "/api/file",
  express.json({ limit: "25mb" }),
  proxyWithHeader(fileService, { timeoutMs: 60000 }),
);
app.use(
  "/api/ai",
  protect,
  express.json({ limit: "64kb" }),
  proxyWithHeader(aiService, { timeoutMs: 180000, stream: true }),
);

// Proxy Socket.IO HTTP polling requests to the terminal service.
app.use(
  "/socket.io",
  protect,
  (req, res) => {
    if (!terminalEnabled) {
      // No terminal sandbox in this deployment (it needs Docker).
      return res.status(503).json({ message: "Terminal is not available in this deployment." });
    }
    const target = new URL(terminalService);
    // The gateway has already validated the client origin. The internal
    // terminal service only allows frontend origins, so forward the request
    // as a non-browser client instead of letting it reject the mobile app's
    // gateway origin.
    const { origin: _origin, ...forwardedHeaders } = req.headers;
    const proxyReq = http.request(
      {
        hostname: target.hostname,
        port: Number(target.port) || 80,
        path: req.originalUrl,
        method: req.method,
        headers: {
          ...forwardedHeaders,
          host: target.host,
          "x-request-id": req.requestId,
          "x-user-id": String(req.user._id),
          ...internalHeaders(),
        },
      },
      (proxyRes) => {
        res.status(proxyRes.statusCode || 502);
        for (const [key, val] of Object.entries(proxyRes.headers)) {
          if (val !== undefined) res.setHeader(key, val);
        }
        proxyRes.pipe(res);
      },
    );
    proxyReq.on("error", (err) => {
      console.error(`[terminal-proxy] ${err.message}`);
      if (!res.headersSent) res.status(502).json({ message: "Terminal service unavailable" });
    });
    req.pipe(proxyReq);
  },
);

app.get("/api/me", protect, getCurrentUser);

app.get(["/", "/health"], (req, res) => {
  res.json({
    status: "ok",
    service: "gateway",
    redis: isRedisReady() ? "ready" : "unavailable",
  });
});

app.get("/ready", (req, res) => {
  if (!isRedisReady()) {
    return res.status(503).json({ status: "not_ready", redis: "unavailable" });
  }
  return res.json({ status: "ready", redis: "ready" });
});

app.use((req, res) => {
  res.status(404).json({ message: "Not found" });
});

app.use(createErrorHandler("gateway"));

const server = app.listen(port, host, () => {
  console.log(`gateway running at ${host}:${port}`);
});

const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Authenticate and proxy WebSocket upgrades for /socket.io to the terminal service.
server.on("upgrade", async (req, socket, head) => {
  // A client that resets the connection must never crash the gateway.
  socket.on("error", () => {});
  if (!req.url?.startsWith("/socket.io")) {
    socket.destroy();
    return;
  }
  if (!terminalEnabled) {
    if (!socket.destroyed) {
      socket.end(
        "HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      );
    }
    return;
  }

  const incomingRequestId = req.headers["x-request-id"];
  const requestId =
    typeof incomingRequestId === "string" &&
    /^[A-Za-z0-9_-]{8,64}$/.test(incomingRequestId)
      ? incomingRequestId
      : crypto.randomUUID();
  const rejectUpgrade = (status, reason) => {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[socket.io-auth] requestId=${requestId} transport=websocket status=${status} reason=${reason}`,
      );
    }
    if (!socket.destroyed) {
      const statusText =
        status === 401
          ? "Unauthorized"
          : status === 403
            ? "Forbidden"
            : "Service Unavailable";
      socket.end(
        `HTTP/1.1 ${status} ${statusText}\r\nX-Request-Id: ${requestId}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
      );
    }
  };

  try {
    const origin = (req.headers.origin || "").replace(/\/$/, "");
    // Native mobile clients (Socket.IO on Android/iOS) set Origin to the
    // gateway URL they connect to. A same-origin upgrade is safe to accept:
    // browsers cannot forge Origin, and cross-site pages still send their own.
    let sameOrigin = false;
    if (origin) {
      try {
        sameOrigin = new URL(origin).host === req.headers.host;
      } catch {
        sameOrigin = false;
      }
    }
    if (origin && !allowedOrigins.includes(origin) && !sameOrigin) {
      rejectUpgrade(403, "origin_not_allowed");
      return;
    }

    let sessionId = null;
    for (const part of String(req.headers.cookie || "").split(";")) {
      const idx = part.indexOf("=");
      if (idx === -1) continue;
      if (part.slice(0, idx).trim() === "session") {
        sessionId = decodeURIComponent(part.slice(idx + 1).trim());
        break;
      }
    }

    if (!sessionId) {
      rejectUpgrade(401, "missing_session_cookie");
      return;
    }
    if (!SESSION_ID_RE.test(sessionId)) {
      rejectUpgrade(401, "invalid_session_cookie");
      return;
    }
    if (!isRedisReady()) {
      rejectUpgrade(503, "session_store_unavailable");
      return;
    }

    let raw;
    try {
      raw = await redis.get(`session-${sessionId}`);
    } catch {
      rejectUpgrade(503, "session_store_unavailable");
      return;
    }
    if (!raw) {
      rejectUpgrade(401, "session_not_found");
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      rejectUpgrade(401, "invalid_session_record");
      return;
    }
    if (!parsed || !isValidObjectId(parsed._id)) {
      rejectUpgrade(401, "invalid_session_record");
      return;
    }

    if (socket.destroyed) return;
    const target = new URL(terminalService);
    // Same rationale as the polling proxy: the gateway owns origin checks.
    const { origin: _origin, ...forwardedHeaders } = req.headers;
    const proxyReq = http.request({
      hostname: target.hostname,
      port: Number(target.port) || 80,
      path: req.url,
      method: "GET",
      headers: {
        ...forwardedHeaders,
        host: target.host,
        "x-request-id": requestId,
        "x-user-id": String(parsed._id),
        ...internalHeaders(),
      },
    });

    if (process.env.NODE_ENV !== "production") {
      console.log(
        `[socket.io-proxy] requestId=${requestId} origin=${origin ? "validated" : "none"} session=valid upstream=${target.host}`,
      );
    }

    proxyReq.on("upgrade", (proxyRes, proxySocket, proxyHead) => {
      if (process.env.NODE_ENV !== "production") {
        console.log(
          `[socket.io-proxy] requestId=${requestId} upstream_status=${proxyRes.statusCode || 101}`,
        );
      }
      const statusLine = `HTTP/1.1 ${proxyRes.statusCode || 101} ${proxyRes.statusMessage || "Switching Protocols"}\r\n`;
      const rawHeaders = Object.entries(proxyRes.headers)
        .flatMap(([k, v]) => (Array.isArray(v) ? v.map((item) => `${k}: ${item}`) : [`${k}: ${v}`]))
        .join("\r\n");
      socket.write(`${statusLine}${rawHeaders}\r\n\r\n`);
      if (proxyHead?.length) socket.write(proxyHead);
      if (head?.length) proxySocket.write(head);
      proxySocket.pipe(socket);
      socket.pipe(proxySocket);
      proxySocket.on("error", () => socket.destroy());
      socket.on("error", () => proxySocket.destroy());
    });

    proxyReq.on("response", (proxyRes) => {
      if (process.env.NODE_ENV !== "production") {
        console.log(
          `[socket.io-proxy] requestId=${requestId} upstream_status=${proxyRes.statusCode || 502} (no upgrade)`,
        );
      }
      const statusLine = `HTTP/1.1 ${proxyRes.statusCode || 502} ${proxyRes.statusMessage || "Bad Gateway"}\r\n`;
      const rawHeaders = Object.entries(proxyRes.headers)
        .flatMap(([key, value]) =>
          Array.isArray(value)
            ? value.map((item) => `${key}: ${item}`)
            : [`${key}: ${value}`],
        )
        .join("\r\n");
      socket.write(`${statusLine}X-Request-Id: ${requestId}\r\n${rawHeaders}\r\n\r\n`);
      proxyRes.pipe(socket);
    });

    proxyReq.on("error", () => {
      if (process.env.NODE_ENV !== "production") {
        console.warn(
          `[terminal-socket-proxy] requestId=${requestId} reason=upstream_unavailable`,
        );
      }
      if (!socket.destroyed) {
        socket.end(
          `HTTP/1.1 502 Bad Gateway\r\nX-Request-Id: ${requestId}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
        );
      }
    });

    proxyReq.end();
  } catch {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[terminal-socket-proxy] requestId=${requestId} reason=proxy_setup_failed`,
      );
    }
    if (!socket.destroyed) {
      socket.end(
        `HTTP/1.1 502 Bad Gateway\r\nX-Request-Id: ${requestId}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
      );
    }
  }
});

configureServerTimeouts(server, { requestTimeoutMs: 180000 });
setupGracefulShutdown({
  label: "gateway",
  server,
  onShutdown: closeRedis,
});
