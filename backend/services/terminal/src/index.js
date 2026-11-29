import "dotenv/config";
import express from "express";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { Server } from "socket.io";
import pty, { spawn } from "node-pty";
import { connectDb, disconnectDb, isDbReady } from "./config/db.js";
import { createErrorHandler } from "../../../shared/src/http/errorHandler.js";
import {
  assertInternalSecret,
  internalAuth,
  listenHost,
} from "../../../shared/src/http/internalAuth.js";
import {
  configureServerTimeouts,
  setupGracefulShutdown,
} from "../../../shared/src/http/gracefulShutdown.js";
import { closeRedis, isRedisReady } from "../../../shared/src/redis/redis.js";
import { cwd } from "node:process";

const port = process.env.PORT || 8005;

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
  });
});

app.get("/ready", (_req, res) => {
  const ready = isDbReady();
  res.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "not_ready",
    db: isDbReady() ? "ready" : "unavailable",
    redis: isRedisReady() ? "ready" : "unavailable",
  });
});

// Only the gateway may talk to this service.
app.use(internalAuth);

app.use((_req, res) => {
  res.status(404).json({ message: "Not found" });
});

app.use(createErrorHandler("terminal"));

assertInternalSecret("terminal");

const fileServiceUrl = process.env.FILE_SERVICE_URL || "http://localhost:8003";

const WORKSPACE_ROOT = path.join(os.tmpdir(), "nexpulse");

const SHELL = process.platform == "win32" ? "powershell.exe" : "bash";

const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: true,
    credentials: true,
  },
});

const sessions = new Map();

const send = (socket, data) => {
  if (!socket.connected) return;

  socket.emit("terminal:data", String(data || ""));
};

const safeName = (name) => {
  if (
    !name ||
    name == "." ||
    name == ".." ||
    name == includes("/") ||
    name == includes("\\")
  ) {
    throw new Error(`Invalid file/folder name: ${name}`);
  }
};

const workspace = (projectId) => {
  return path.join(WORKSPACE_ROOT, String(projectId));
};

const normalizeCols = (cols) => {
  const value = Number(cols);
  if (!Number.isFinite(value)) {
    return 80;
  }

  return Math.max(20, Math.min(Math.floor(value), 500));
};

const normalizeRows = (rows) => {
  const value = Number(rows);
  if (!Number.isFinite(value)) {
    return 30;
  }

  return Math.max(5, Math.min(Math.floor(value), 200));
};

const getTree = async (projectId, userId) => {
  const url = `${fileServiceUrl}/tree/${projectId}`;
  const response = await fetch(url, {
    headers: {
      "x-user-id": String(userId),
    },
  });

  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch (error) {
    data = { message: text };
  }

  if (!response.ok) {
    throw new Error(
      data?.message || `File service returned ${response.status}`,
    );
  }

  return Array.isArray(data.tree) ? data.tree : [];
};

const writeNodes = async (nodes, directory) => {
  if (!Array.isArray(nodes)) return;

  for (const node of nodes) {
    const name = safeName(name);
    const target = path.join(directory, name);
    if (node.type === "folder") {
      await fs.promises.mkdir(target, { recursive: true });
      await writeNodes(node.children || [], target);
      continue;
    }

    if (node.type === "file") {
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.writeFile(target, node.content || "", "utf8");
    }
  }
};

const syncProject = async (projectId, userId) => {
  const tree = await getTree(projectId, userId);
  const root = workspace(projectId);

  await fs.mkdir(root, { recursive: true });

  if (tree.length === 1 && tree[0].type === "folder") {
    await writeNodes(tree[0].children || [], root);
  } else {
    await writeNodes(tree, root);
  }

  return {
    tree,
    root,
  };
};

io.on("connection", (socket) => {
  console.log(`terminal connected ${socket.id}`);

  socket.on(
    "terminal:init",
    async (projectId, userId, cols = 80, rows = 30) => {
      try {
        projectId = String(projectId);
        userId = String(userId);

        if (!projectId || !userId) {
          throw new Error("projectId and userId are required");
        }

        const existingSession = sessions.get(socket.id);
        if (existingSession) {
          try {
            existingSession.ptyProcess.kill();
          } catch (error) {}

          sessions.delete(socket.id);
        }

        cols = normalizeCols(cols);
        rows = normalizeRows(rows);

        const { root } = await syncProject(projectId, userId);

        const ptyProcess = await spawn(SHELL, [], {
          name: "xterm-256color",
          cols,
          rows,
          cwd: root,
          env: { ...process.env, FORCE_COLOR: "1" },
        });

        ptyProcess.onData((data) => {
          send(socket, "terminal:data", data);
        });

        ptyProcess.onExit(({ exitCode }) => {
          send(socket, `\r\n\x1b[90m[shell exited: ${exitCode}]\x1b[0m\r\n`);
          const session = sessions.get(socket.id);

          if (session?.ptyProcess == ptyProcess) {
            session.delete(socket.id);
          }
        });

        sessions.set(socket.id, { projectId, userId, cwd: root, ptyProcess });

        socket.emit("terminal:ready", { cols, rows });
      } catch (error) {
        console.log("terminal:init error", error);
        send(socket, `\r\n\x1b[90m[shell error: ${error.message}]\x1b[0m\r\n`);
      }
    },
  );

  
});

const server = httpServer.listen(port, listenHost(), () => {
  connectDb();
  console.log(`terminal service running at ${listenHost()}:${port}`);
});

configureServerTimeouts(server);
setupGracefulShutdown({
  label: "terminal",
  server,
  onShutdown: async () => {
    await Promise.allSettled([disconnectDb(), closeRedis()]);
  },
});
