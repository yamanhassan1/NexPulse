import { test, expect } from "@playwright/test";
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";
import AxeBuilder from "@axe-core/playwright";

const FRONTEND_DIR = path.resolve(import.meta.dirname, "..");
const ROOT_DIR = path.resolve(FRONTEND_DIR, "..");
const requireAuth = createRequire(path.join(ROOT_DIR, "backend", "services", "auth", "package.json"));
const requireGw = createRequire(path.join(ROOT_DIR, "backend", "gateway", "package.json"));
const requireFrontend = createRequire(path.join(FRONTEND_DIR, "package.json"));
const mongoose = requireAuth("mongoose");
const Redis = requireGw("ioredis");
const { io } = requireFrontend("socket.io-client");
const FRONTEND_PORT = process.env.E2E_FRONTEND_PORT || "5179";
const GATEWAY_PORT = process.env.E2E_GATEWAY_PORT || "8000";
const AUTH_PORT = process.env.E2E_AUTH_PORT || "8001";
const PROJECT_PORT = process.env.E2E_PROJECT_PORT || "8002";
const FILE_PORT = process.env.E2E_FILE_PORT || "8003";
const TERMINAL_PORT = process.env.E2E_TERMINAL_PORT || "8005";
const FRONTEND_ORIGIN = `http://localhost:${FRONTEND_PORT}`;
const GATEWAY_URL = `http://localhost:${GATEWAY_PORT}`;
const AUTH_URL = `http://127.0.0.1:${AUTH_PORT}`;
const PROJECT_URL = `http://127.0.0.1:${PROJECT_PORT}`;
const FILE_URL = `http://127.0.0.1:${FILE_PORT}`;
const TERMINAL_URL = `http://127.0.0.1:${TERMINAL_PORT}`;
let e2eWorkspaceRoot;

const TEST_DB =
  process.env.E2E_MONGODB_URI || "mongodb://127.0.0.1:27017/nexpulse_e2e_test";
const REDIS_URL = process.env.E2E_REDIS_URL || "redis://127.0.0.1:6379";
const INTERNAL_SECRET = "e2e-internal-secret-999";

const children = [];
let redis;
let userA;
let userB;
let sidA;
let sidB;
let gwChild;

function startProc(cmd, args, cwd, env = {}) {
  const child = spawn(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: "ignore",
  });
  children.push(child);
  return child;
}

async function assertPortAvailable(port) {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(Number(port), "127.0.0.1", () => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });
}

function connectSocket(cookie, transport, origin = FRONTEND_ORIGIN) {
  return new Promise((resolve, reject) => {
    const socket = io(GATEWAY_URL, {
      path: "/socket.io",
      transports: [transport],
      reconnection: false,
      timeout: 5000,
      extraHeaders: {
        Origin: origin,
        ...(cookie ? { Cookie: `session=${cookie}` } : {}),
      },
    });
    const timeout = setTimeout(() => finish(new Error("Socket connection timed out")), 7000);
    let settled = false;

    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      const activeTransport = socket.io.engine?.transport?.name;
      socket.disconnect();
      if (error) reject(error);
      else resolve(activeTransport);
    };

    socket.once("connect", () => finish());
    socket.once("connect_error", (error) => finish(error));
  });
}

function terminalInitError(cookie, projectId) {
  return new Promise((resolve, reject) => {
    const socket = io(GATEWAY_URL, {
      path: "/socket.io",
      transports: ["websocket"],
      reconnection: false,
      timeout: 5000,
      extraHeaders: {
        Origin: FRONTEND_ORIGIN,
        Cookie: `session=${cookie}`,
      },
    });
    const timeout = setTimeout(() => finish(new Error("Terminal init timed out")), 10000);
    let settled = false;
    const finish = (error, payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      socket.disconnect();
      if (error) reject(error);
      else resolve(payload);
    };
    socket.once("connect", () => {
      socket.emit("terminal:init", { projectId, cols: 80, rows: 24 });
    });
    socket.once("terminal:error", (payload) => finish(null, payload));
    socket.once("connect_error", (error) => finish(error));
  });
}

function terminalSession(cookie, projectId) {
  return new Promise((resolve, reject) => {
    const socket = io(GATEWAY_URL, {
      path: "/socket.io",
      transports: ["websocket"],
      reconnection: true,
      reconnectionAttempts: 3,
      timeout: 5000,
      extraHeaders: {
        Origin: FRONTEND_ORIGIN,
        Cookie: `session=${cookie}`,
      },
    });
    const timeout = setTimeout(() => finish(new Error("Terminal session timed out")), 15000);
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      socket.off("terminal:ready", onReady);
      socket.off("terminal:error", onError);
      socket.off("connect_error", onError);
      if (error) {
        socket.disconnect();
        reject(error);
      } else {
        resolve(socket);
      }
    };
    const onReady = () => finish();
    const onError = (error) => finish(error instanceof Error ? error : new Error(error.message));

    socket.once("terminal:ready", onReady);
    socket.once("terminal:error", onError);
    socket.once("connect_error", onError);
    socket.once("connect", () => {
      socket.emit("terminal:resume", (result) => {
        if (!result?.resumed) {
          socket.emit("terminal:init", { projectId, cols: 80, rows: 24 });
        }
      });
    });
  });
}

function reconnectTerminalSession(socket) {
  return new Promise((resolve, reject) => {
    const originalSocketId = socket.id;
    let disconnected = false;
    const timeout = setTimeout(() => finish(new Error("Terminal session did not reconnect")), 15000);
    const finish = (error, result) => {
      clearTimeout(timeout);
      socket.off("disconnect", onDisconnect);
      socket.off("connect", onConnect);
      if (error) reject(error);
      else resolve(result);
    };
    const onDisconnect = (reason) => {
      if (reason !== "io client disconnect") disconnected = true;
    };
    const onConnect = () => {
      if (!disconnected) return;
      socket.emit("terminal:resume", (result) => {
        if (!result?.resumed) {
          finish(new Error("Terminal session was not resumed"));
          return;
        }
        finish(null, {
          sameSocketId: socket.id === originalSocketId,
          recovered: socket.recovered,
        });
      });
    };

    socket.on("disconnect", onDisconnect);
    socket.on("connect", onConnect);
    socket.io.engine.close();
  });
}

function closeTerminalSession(socket) {
  return new Promise((resolve) => {
    if (!socket.connected) {
      socket.disconnect();
      resolve();
      return;
    }
    const fallback = setTimeout(() => {
      socket.disconnect();
      resolve();
    }, 1000);
    socket.emit("terminal:close", () => {
      clearTimeout(fallback);
      socket.disconnect();
      resolve();
    });
  });
}

async function runTerminalCommand(page, command) {
  await page.keyboard.type(command, { delay: 5 });
  await page.keyboard.press("Enter");
}

function findTreeNode(nodes, name) {
  for (const node of nodes) {
    if (node.name === name) return node;
    const child = findTreeNode(node.children || [], name);
    if (child) return child;
  }
  return null;
}

function stopE2EContainers() {
  if (!e2eWorkspaceRoot) return;
  const containers = spawnSync(
    "docker",
    ["ps", "-aq", "--filter", "label=com.nexpulse.managed=true"],
    { encoding: "utf8", windowsHide: true },
  );
  if (containers.error) throw containers.error;
  if (containers.status !== 0) {
    throw new Error(`Could not list terminal containers: ${containers.stderr}`);
  }

  const workspaceRoot = path.resolve(e2eWorkspaceRoot);
  for (const id of containers.stdout.split(/\r?\n/).filter(Boolean)) {
    const inspection = spawnSync(
      "docker",
      ["inspect", "--format", "{{range .Mounts}}{{.Source}}{{end}}", id],
      { encoding: "utf8", windowsHide: true },
    );
    if (inspection.error) throw inspection.error;
    if (inspection.status !== 0) {
      if (/no such object|no such container|not found/i.test(String(inspection.stderr || ""))) {
        continue;
      }
      throw new Error(`Could not inspect terminal container ${id}: ${inspection.stderr}`);
    }

    const mountPath = inspection.stdout.trim();
    const relativePath = path.relative(workspaceRoot, path.resolve(mountPath));
    if (relativePath === ".." || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) {
      continue;
    }

    const stopped = spawnSync("docker", ["stop", "--timeout", "2", id], {
      encoding: "utf8",
      windowsHide: true,
    });
    if (stopped.error) throw stopped.error;
    if (
      stopped.status !== 0 &&
      !/no such container/i.test(String(stopped.stderr || ""))
    ) {
      throw new Error(`Could not stop E2E terminal container ${id}: ${stopped.stderr}`);
    }
  }
}

async function waitReady(url) {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      /* ignore while service is starting */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Service did not become ready: ${url}`);
}

test.beforeAll(async () => {
  test.setTimeout(300_000);
  e2eWorkspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nexpulse-e2e-workspaces-"));
  const terminalDir = path.join(ROOT_DIR, "backend", "services", "terminal");
  const imageArgs = [
    "build",
    "--tag",
    process.env.NEXPULSE_TERMINAL_IMAGE || "nexpulse-terminal:dev",
    "--file",
    path.join(terminalDir, "Dockerfile"),
  ];
  if (process.env.NEXPULSE_APT_MIRROR) {
    imageArgs.push("--build-arg", `APT_MIRROR=${process.env.NEXPULSE_APT_MIRROR}`);
  }
  imageArgs.push(terminalDir);
  const imageBuild = spawnSync("docker", imageArgs, { stdio: "inherit", windowsHide: true });
  if (imageBuild.error) throw imageBuild.error;
  if (imageBuild.status !== 0) {
    throw new Error(`Terminal sandbox image build failed with exit code ${imageBuild.status}`);
  }

  const frontendBuild = spawnSync(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "build"],
    {
      cwd: FRONTEND_DIR,
      env: { ...process.env, VITE_SERVER_URL: GATEWAY_URL },
      stdio: "inherit",
      windowsHide: true,
    },
  );
  if (frontendBuild.error) throw frontendBuild.error;
  if (frontendBuild.status !== 0) {
    throw new Error(`Frontend E2E build failed with exit code ${frontendBuild.status}`);
  }

  await Promise.all([
    FRONTEND_PORT,
    GATEWAY_PORT,
    AUTH_PORT,
    PROJECT_PORT,
    FILE_PORT,
    TERMINAL_PORT,
  ].map(assertPortAvailable));

  redis = new Redis(REDIS_URL);
  await mongoose.connect(TEST_DB);
  await mongoose.connection.dropDatabase();

  const User = mongoose.model("User", new mongoose.Schema({
    name: String,
    email: String,
    firebaseUid: String,
    avatar: String,
  }));
  userA = await User.create({ name: "E2E User A", email: "e2ea@nexpulse.local", firebaseUid: "e2e-a", avatar: "" });
  userB = await User.create({ name: "E2E User B", email: "e2eb@nexpulse.local", firebaseUid: "e2e-b", avatar: "" });

  sidA = crypto.randomUUID();
  sidB = crypto.randomUUID();
  await redis.set(`session-${sidA}`, JSON.stringify({ _id: String(userA._id), name: userA.name, email: userA.email, avatar: "" }), "EX", 3600);
  await redis.set(`session-${sidB}`, JSON.stringify({ _id: String(userB._id), name: userB.name, email: userB.email, avatar: "" }), "EX", 3600);

  const env = { NODE_ENV: "development", MONGODB_URI: TEST_DB, REDIS_URL, INTERNAL_SECRET, HOST: "127.0.0.1" };
  startProc(process.execPath, ["src/index.js"], path.join(ROOT_DIR, "backend/services/auth"), { ...env, PORT: AUTH_PORT });
  startProc(process.execPath, ["src/index.js"], path.join(ROOT_DIR, "backend/services/file"), { ...env, PORT: FILE_PORT });
  startProc(process.execPath, ["src/index.js"], path.join(ROOT_DIR, "backend/services/project"), {
    ...env,
    PORT: PROJECT_PORT,
    FILE_SERVICE: FILE_URL,
  });
  startProc(process.execPath, ["src/index.js"], path.join(ROOT_DIR, "backend/services/terminal"), {
    ...env,
    PORT: TERMINAL_PORT,
    FILE_SERVICE_URL: FILE_URL,
    PROJECT_SERVICE_URL: PROJECT_URL,
    FRONTEND_URL: FRONTEND_ORIGIN,
    NEXPULSE_WORKSPACE_ROOT: e2eWorkspaceRoot,
  });
  gwChild = startProc(process.execPath, ["src/index.js"], path.join(ROOT_DIR, "backend/gateway"), {
    ...env,
    PORT: GATEWAY_PORT,
    FRONTEND_URL: FRONTEND_ORIGIN,
    AUTH_SERVICE: AUTH_URL,
    PROJECT_SERVICE: PROJECT_URL,
    FILE_SERVICE: FILE_URL,
    TERMINAL_SERVICE: TERMINAL_URL,
  });
  startProc(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--port", FRONTEND_PORT, "--strictPort", "--host", "localhost"], FRONTEND_DIR);

  await Promise.all([
    waitReady(`${AUTH_URL}/ready`),
    waitReady(`${PROJECT_URL}/ready`),
    waitReady(`${FILE_URL}/ready`),
    waitReady(`${TERMINAL_URL}/ready`),
    waitReady(`${GATEWAY_URL}/ready`),
    waitReady(`${FRONTEND_ORIGIN}/`),
  ]);
});

test.afterAll(async () => {
  for (const child of children) {
    try {
      child.kill("SIGTERM");
    } catch {
      /* ignore already-exited child */
    }
  }
  await Promise.all(children.map((child) => {
    if (child.exitCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, 15000);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }));
  stopE2EContainers();
  if (e2eWorkspaceRoot) {
    await fs.rm(e2eWorkspaceRoot, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 1000,
    });
  }
  if (redis) {
    await redis.del(`session-${sidA}`, `session-${sidB}`, `projects:user:${userA?._id}`, `projects:user:${userB?._id}`);
    redis.disconnect();
  }
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
});

test("Responsive signin and protected-route shell", async ({ browser }) => {
  const viewports = [
    { width: 640, height: 400 },
    { width: 320, height: 568 },
    { width: 375, height: 812 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1280, height: 800 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ];
  for (const viewport of viewports) {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    await page.goto(`${FRONTEND_ORIGIN}/signin`);
    await expect(page.getByRole("heading", { name: /welcome|sign in/i })).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
    }));
    expect(dimensions.documentWidth, `${viewport.width}px viewport overflow`).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
    await ctx.close();
  }

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(`${FRONTEND_ORIGIN}/signin`);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations).toEqual([]);
  await ctx.close();
});

test("1. Authentication, invalid session, protected routes & logout", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  const unauthenticatedPolling = await page.request.get(
    `${GATEWAY_URL}/socket.io/?EIO=4&transport=polling`,
  );
  expect(unauthenticatedPolling.status()).toBe(401);
  expect(await unauthenticatedPolling.json()).toEqual({ message: "unauthorized" });
  const unauthenticatedWebSocket = await connectSocket(
    null,
    "websocket",
    "http://localhost:5174",
  ).then(
    () => null,
    (error) => error,
  );
  expect(unauthenticatedWebSocket).toBeTruthy();

  // Protected route unauthenticated -> redirects to /signin
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Continue with Google/i })).toBeVisible();

  // Invalid session cookie -> rejected with 401
  await ctx.addCookies([{ name: "session", value: "not-a-valid-uuid", domain: "localhost", path: "/" }]);
  const invalidSessionPolling = await page.request.get(
    `${GATEWAY_URL}/socket.io/?EIO=4&transport=polling`,
  );
  expect(invalidSessionPolling.status()).toBe(401);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Continue with Google/i })).toBeVisible();

  // Valid session cookie -> Dashboard loads & persists across refresh
  const logoutSid = crypto.randomUUID();
  await redis.set(`session-${logoutSid}`, JSON.stringify({ _id: String(userA._id), name: userA.name, email: userA.email, avatar: "" }), "EX", 3600);
  await ctx.clearCookies();
  await ctx.addCookies([{ name: "session", value: logoutSid, domain: "localhost", path: "/" }]);
  expect(await connectSocket(logoutSid, "polling", "http://localhost:5174")).toBe("polling");
  expect(await connectSocket(logoutSid, "websocket", "http://localhost:5174")).toBe("websocket");
  const disallowedOrigin = await connectSocket(
    logoutSid,
    "websocket",
    "http://localhost:5999",
  ).then(
    () => null,
    (error) => error,
  );
  expect(disallowedOrigin).toBeTruthy();
  await page.goto("/");
  await expect(page.getByText(/Welcome back, E2E/i)).toBeVisible();

  await page.reload();
  await expect(page.getByText(/Welcome back, E2E/i)).toBeVisible();

  // Logout invalidates session & redirects to SignIn
  await page.getByRole("button", { name: /E2E User A/i }).click();
  await page.getByRole("menuitem", { name: /Logout/i }).click();
  await expect(page.getByRole("button", { name: /Continue with Google/i })).toBeVisible();
  expect(await redis.get(`session-${logoutSid}`)).toBeNull();

  await page.goto("/");
  await expect(page.getByRole("button", { name: /Continue with Google/i })).toBeVisible();
  await ctx.close();
});

test("2. Dashboard, project CRUD, ownership isolation, Monaco, Preview, Terminal & ThemeSwitcher", async ({ browser }) => {
  test.setTimeout(120_000);
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctxA.newPage();
  const consoleErrors = [];
  const serverErrors = [];
  const loadedChunks = new Set();
  let terminalWebSocketFrames = 0;
  let terminalWebSocketCloseCount = 0;

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("websocket", (websocket) => {
    if (new URL(websocket.url()).pathname === "/socket.io/") {
      websocket.on("framereceived", () => {
        terminalWebSocketFrames += 1;
      });
      websocket.on("close", () => {
        terminalWebSocketCloseCount += 1;
      });
    }
  });
  page.on("response", (res) => {
    if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    if (res.url().includes("/assets/") && res.url().endsWith(".js")) {
      loadedChunks.add(path.basename(new URL(res.url()).pathname));
    }
  });

  await ctxA.addCookies([{ name: "session", value: sidA, domain: "localhost", path: "/" }]);

  // Measure Web Vitals on Dashboard
  await page.addInitScript(() => {
    window.__vitals = { lcp: 0, cls: 0 };
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      if (entries.length) window.__vitals.lcp = entries[entries.length - 1].startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (!e.hadRecentInput) window.__vitals.cls += e.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });

  await page.goto("/");
  await expect(page.getByText(/Welcome back, E2E/i)).toBeVisible();
  await page.waitForTimeout(300);

  const dashboardAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(dashboardAxe.violations).toEqual([]);
  await page.setViewportSize({ width: 375, height: 812 });
  const dashboardMobileWidth = await page.evaluate(() => ({
    viewportWidth: document.documentElement.clientWidth,
    documentWidth: document.documentElement.scrollWidth,
  }));
  expect(dashboardMobileWidth.documentWidth).toBeLessThanOrEqual(dashboardMobileWidth.viewportWidth + 1);
  await page.setViewportSize({ width: 1280, height: 800 });

  // Collect Dashboard initial Web Vitals & JS transfer size before opening editor
  const dashMetrics = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const jsResources = performance.getEntriesByType("resource").filter((r) => r.name.endsWith(".js"));
    const totalJsBytes = jsResources.reduce((s, r) => s + (r.transferSize || r.encodedBodySize || 0), 0);
    return {
      lcpMs: Math.round(window.__vitals?.lcp || 0),
      cls: +(window.__vitals?.cls || 0).toFixed(4),
      domContentLoadedMs: Math.round(nav?.domContentLoadedEventEnd || 0),
      loadMs: Math.round(nav?.loadEventEnd || 0),
      initialJsCount: jsResources.length,
      initialJsKB: +(totalJsBytes / 1024).toFixed(1),
    };
  });
  console.log("DASHBOARD_METRICS:", JSON.stringify(dashMetrics));

  // Verify Monaco is NOT loaded on Dashboard (lazy-loaded only when editor opens)
  const monacoBeforeEditor = [...loadedChunks].some((f) => f.includes("MonacoEditor") || f.includes("editor.api"));
  expect(monacoBeforeEditor).toBe(false);

  // Create project via UI and open it
  await page.getByRole("button", { name: /New Project/i }).click();
  await expect(page.getByRole("dialog", { name: "Create Project" })).toBeVisible();
  await expect(page.getByLabel("Project Name")).toBeFocused();
  await page.waitForTimeout(350);
  const createDialogAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(createDialogAxe.violations).toEqual([]);
  await page.getByLabel("Project Name").fill("E2E Alpha");
  await page.getByRole("button", { name: /^Create Project$/i }).click();
  await expect(page.getByText("E2E Alpha")).toBeVisible();
  await page.getByText("E2E Alpha").first().click();
  await page.waitForURL(/\/project\/[a-f0-9]+/i);
  await expect(page.getByRole("button", { name: "Terminal" })).toBeVisible();
  await page.waitForTimeout(350);
  const projectAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(projectAxe.violations).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  const projectMobileWidth = await page.evaluate(() => ({
    viewportWidth: document.documentElement.clientWidth,
    documentWidth: document.documentElement.scrollWidth,
  }));
  expect(projectMobileWidth.documentWidth).toBeLessThanOrEqual(projectMobileWidth.viewportWidth + 1);
  await page.setViewportSize({ width: 1280, height: 800 });

  const projectUrl = page.url();
  const projectId = projectUrl.split("/project/")[1];

  // User B ownership isolation check
  const ctxB = await browser.newContext();
  await ctxB.addCookies([{ name: "session", value: sidB, domain: "localhost", path: "/" }]);
  const pageB = await ctxB.newPage();
  const bResp = await pageB.request.get(`${GATEWAY_URL}/api/project/${projectId}`);
  expect(bResp.status()).toBe(404);
  const deniedTerminal = await terminalInitError(sidB, projectId);
  expect(deniedTerminal.message).toMatch(/project|access/i);
  await ctxB.close();

  // Theme switching (lazy-loaded ThemeSwitcher)
  await page.getByRole("button", { name: /Change theme/i }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("Search themes")).toBeFocused();
  await page.waitForTimeout(350);
  const themeAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(themeAxe.violations).toEqual([]);
  await page.keyboard.press("Escape");

  // Real PTY Terminal: open, wait for Connected badge, type command, verify output
  await page.getByRole("button", { name: "Terminal", exact: true }).click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible({ timeout: 15000 });
  await expect.poll(() => terminalWebSocketFrames).toBeGreaterThan(0);
  await expect(page.locator(".xterm-screen")).toBeVisible();
  await page.locator(".xterm-helper-textarea").focus();
  await runTerminalCommand(page, "echo NEX_PTY_OK");
  await expect(page.locator(".xterm-rows")).toContainText("NEX_PTY_OK", { timeout: 10000 });

  const framesBeforeSecondSession = terminalWebSocketFrames;
  await page.getByRole("button", { name: "New Terminal" }).click();
  const terminalTwo = page.getByRole("tabpanel", { name: "Terminal 2" });
  await expect(terminalTwo).toBeVisible();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible({ timeout: 15000 });
  await expect.poll(() => terminalWebSocketFrames).toBeGreaterThan(framesBeforeSecondSession);
  await terminalTwo.locator(".xterm-helper-textarea").focus();
  await runTerminalCommand(page, "echo NEX_PTY_SECOND");
  await expect(terminalTwo.locator(".xterm-rows")).toContainText("NEX_PTY_SECOND", { timeout: 10000 });

  const thirdTerminal = await terminalSession(sidA, projectId);
  const reconnectResult = await reconnectTerminalSession(thirdTerminal);
  expect(reconnectResult).toEqual({ sameSocketId: true, recovered: true });
  const overLimitTerminal = await terminalInitError(sidA, projectId);
  expect(overLimitTerminal.message).toMatch(/session limit|capacity/i);
  await closeTerminalSession(thirdTerminal);

  await page.getByRole("tab", { name: /Terminal 1/ }).click();
  const terminalOne = page.getByRole("tabpanel", { name: "Terminal 1" });
  await expect(terminalOne.locator(".xterm-rows")).toContainText("NEX_PTY_OK");
  const closesBeforeTabRemoval = terminalWebSocketCloseCount;
  await page.getByRole("button", { name: "Close Terminal 2" }).click();
  await expect.poll(() => terminalWebSocketCloseCount).toBeGreaterThan(closesBeforeTabRemoval);
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();

  const resizeHandle = page.getByRole("separator", { name: "Resize terminal panel" });
  await resizeHandle.focus();
  await page.keyboard.press("ArrowUp");
  await expect(resizeHandle).toHaveAttribute("aria-valuenow", "280");
  await page.getByRole("button", { name: "Maximize terminal panel" }).click();
  await expect(page.getByRole("button", { name: "Restore terminal panel" })).toBeVisible();
  await page.getByRole("button", { name: "Restore terminal panel" }).click();
  await page.getByRole("button", { name: "Search terminal" }).click();
  await page.getByRole("searchbox", { name: "Find in terminal output" }).fill("NEX_PTY_OK");
  await page.getByRole("button", { name: "Next terminal match" }).click();
  await page.getByRole("button", { name: "Close terminal search" }).click();

  // Create files via authenticated API for Explorer / Monaco / Preview test
  const treeRes = await page.request.get(`${GATEWAY_URL}/api/file/tree/${projectId}`);
  const treeJson = await treeRes.json();
  const rootId = treeJson[0]._id;
  for (const [name, content] of [
    ["index.html", "<!doctype html><html><link rel='stylesheet' href='./styles.css'><body><h1>Hi</h1><script src='./app.js'></script></body></html>"],
    ["styles.css", "body { color: red; }"],
    ["app.js", "console.log('ready');"],
  ]) {
    await page.request.post(`${GATEWAY_URL}/api/file/create-file`, {
      data: { projectId, parentId: rootId, name, content },
    });
  }
  await page.reload();
  await page.getByText("index.html").first().click();
  await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 20000 });

  // Verify Monaco chunk actually lazy-loaded now
  const monacoAfterEditor = [...loadedChunks].some((f) => f.includes("MonacoEditor") || f.includes("editor.api"));
  expect(monacoAfterEditor).toBe(true);

  // Edit & save index.html, styles.css, app.js via UI + API seed for clean preview test
  await page.getByRole("tab", { name: "Preview" }).click();
  await expect(page.locator('iframe[title*="Preview"]')).toBeVisible();

  // Toggle fullscreen preview
  await page.getByRole("button", { name: /View preview full screen/i }).click();
  await expect(page.getByRole("button", { name: /Exit full-screen preview/i })).toBeVisible();
  await page.keyboard.press("Escape");

  // Switch back to Editor, open app.js, edit, save, and measure tab-switch heap stability
  await page.getByRole("tab", { name: "Editor" }).click();
  await page.getByText("app.js").first().click();
  await page.locator(".monaco-editor").click();
  await page.keyboard.type("console.log('e2e');");
  await expect(page.getByText("Unsaved", { exact: true })).toBeVisible({ timeout: 5000 });
  const editorSave = page.waitForResponse((response) =>
    response.url().includes("/api/file/update/") &&
    response.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: "Save file" }).click();
  const editorSaveResponse = await editorSave;
  expect(editorSaveResponse.ok()).toBe(true);
  expect((await editorSaveResponse.json()).content).toContain("console.log('e2e');");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 10000 });

  // The sandbox starts at the selected project's mounted root. DB-backed editor
  // changes flow into it, and terminal changes flow back to Explorer and Monaco.
  await page.getByRole("button", { name: "Terminal", exact: true }).click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible({ timeout: 20000 });
  const syncTerminal = page.getByRole("tabpanel", { name: "Terminal 1" });
  await syncTerminal.locator(".xterm-helper-textarea").focus();
  await expect(syncTerminal.locator(".xterm-rows")).toContainText("/workspace", { timeout: 15000 });
  await runTerminalCommand(page, 'echo "NEX_CWD=$(pwd)"');
  await expect(syncTerminal.locator(".xterm-rows")).toContainText("NEX_CWD=/workspace", {
    timeout: 10000,
  });
  await runTerminalCommand(page, "ls -A");
  await expect(syncTerminal.locator(".xterm-rows")).toContainText("app.js", { timeout: 10000 });
  await runTerminalCommand(page, "cat app.js");
  await expect(syncTerminal.locator(".xterm-rows")).toContainText("console.log('e2e');", { timeout: 10000 });
  await runTerminalCommand(page, "printf 'Hello from NexPulse terminal\\n' > terminal-created.txt");
  const terminalCreatedFile = page.getByRole("treeitem", { name: /terminal-created\.txt/ });
  await expect(terminalCreatedFile).toBeVisible({ timeout: 15000 });
  await terminalCreatedFile.click();
  await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".monaco-editor")).toContainText("Hello from NexPulse terminal", {
    timeout: 15000,
  });
  const treeAfterTerminalCreate = await page.request.get(`${GATEWAY_URL}/api/file/tree/${projectId}`);
  const terminalFileNode = findTreeNode(await treeAfterTerminalCreate.json(), "terminal-created.txt");
  expect(terminalFileNode?._id).toBeTruthy();
  await syncTerminal.locator(".xterm-helper-textarea").focus();
  await runTerminalCommand(page, "printf 'Updated by terminal\\n' > terminal-created.txt");
  await expect.poll(async () => {
    const response = await page.request.get(
      `${GATEWAY_URL}/api/file/${terminalFileNode._id}?projectId=${projectId}`,
    );
    const file = await response.json();
    return file.content;
  }, { timeout: 20000 }).toContain("Updated by terminal");
  await runTerminalCommand(page, "cat terminal-created.txt");
  await expect(syncTerminal.locator(".xterm-rows")).toContainText("Updated by terminal", {
    timeout: 10000,
  });
  await expect(page.locator(".monaco-editor")).toContainText("Updated by terminal", {
    timeout: 15000,
  });
  await page.getByRole("button", { name: "Close Terminal 1" }).click();
  await page.getByRole("button", { name: "Terminal", exact: true }).click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible({ timeout: 20000 });
  const reopenedTerminal = page.getByRole("tabpanel", { name: "Terminal 1" });
  await reopenedTerminal.locator(".xterm-helper-textarea").focus();
  await expect(reopenedTerminal.locator(".xterm-rows")).toContainText("/workspace", {
    timeout: 15000,
  });
  await runTerminalCommand(page, "cat terminal-created.txt");
  await expect(reopenedTerminal.locator(".xterm-rows")).toContainText("Updated by terminal", {
    timeout: 10000,
  });

  const heapBeforeTabs = await page.evaluate(() =>
    performance.memory ? +(performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(1) : null,
  );
  const tTab0 = Date.now();
  for (let i = 0; i < 6; i++) {
    await page.getByRole("tab", { name: i % 2 === 0 ? /index\.html/i : /app\.js/i }).first().click();
  }
  const tabSwitchAvgMs = +((Date.now() - tTab0) / 6).toFixed(1);
  const heapAfterTabs = await page.evaluate(() =>
    performance.memory ? +(performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(1) : null,
  );
  console.log("EDITOR_METRICS:", JSON.stringify({ tabSwitchAvgMs, heapBeforeTabs, heapAfterTabs }));

  // Responsive mobile viewport check
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  expect(overflow).toBe(false);

  // Navigate back to Dashboard and verify 404 route as well
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/does-not-exist");
  await expect(page.getByRole("heading", { name: /Page not found/i })).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("E2E Alpha")).toBeVisible();

  expect(serverErrors).toEqual([]);
  // Filter out intentional 401/network noise only if none expected; here all calls were authenticated
  expect(consoleErrors).toEqual([]);
  await ctxA.close();
});

test("3. Expired terminal session stops retries and returns to SignIn", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  let socketUnauthorizedResponses = 0;
  page.on("response", (response) => {
    if (
      response.status() === 401 &&
      response.url().includes("/socket.io/?EIO=")
    ) {
      socketUnauthorizedResponses += 1;
    }
  });

  await ctx.addCookies([{ name: "session", value: sidA, domain: "localhost", path: "/" }]);
  await page.goto("/");
  await expect(page.getByText(/Welcome back, E2E/i)).toBeVisible();
  await page.getByRole("button", { name: /New Project/i }).click();
  await page.getByLabel("Project Name").fill("E2E Expired Terminal Session");
  await page.getByRole("button", { name: /^Create Project$/i }).click();
  await expect(page.getByText("E2E Expired Terminal Session")).toBeVisible();
  await page.getByText("E2E Expired Terminal Session").first().click();
  await page.waitForURL(/\/project\/[a-f0-9]+/i);
  await page.getByRole("button", { name: "Terminal", exact: true }).click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible({ timeout: 15000 });

  await redis.del(`session-${sidA}`);
  await page.getByRole("button", { name: "New Terminal" }).click();
  await expect(page.getByRole("button", { name: /Continue with Google/i })).toBeVisible({
    timeout: 10000,
  });
  await page.waitForTimeout(1500);
  expect(socketUnauthorizedResponses).toBe(1);
  await ctx.close();
});

test("4. Gateway unavailable surfaces controlled SessionError without infinite /api/me retries", async ({ browser }) => {
  // Stop gateway process to simulate gateway down
  try {
    gwChild.kill("SIGTERM");
  } catch {
    /* ignore */
  }
  await new Promise((r) => setTimeout(r, 400));

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  let meAttempts = 0;
  page.on("request", (req) => {
    if (req.url().includes("/api/me")) meAttempts += 1;
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: /We can't reach NexPulse/i })).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(1500);

  // Bounded at MAX_ATTEMPTS = 2 (no infinite retry loop)
  expect(meAttempts).toBeLessThanOrEqual(2);
  expect(meAttempts).toBeGreaterThanOrEqual(1);
  await ctx.close();
});
