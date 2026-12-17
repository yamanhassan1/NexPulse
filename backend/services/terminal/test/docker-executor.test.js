import assert from "node:assert/strict";
import test from "node:test";
import {
  createContainerArgs,
  containerNameForSocket,
  prepareWorkspaceMount,
  resolveTerminalEgressPolicy,
  resolveTerminalNetwork,
  stopContainer,
} from "../src/dockerExecutor.js";
import { __workspaceSyncTestUtils } from "../src/workspaceSync.js";

const userId = "64a000000000000000000001";
const projectId = "64a000000000000000000002";

test("terminal containers mount only the validated project workspace with resource limits", () => {
  const args = createContainerArgs({
    root: "C:\\NexPulse\\workspaces\\user\\project",
    name: "nexpulse-terminal-safe-id",
    userId,
    projectId,
    env: { NODE_ENV: "development" },
  });

  assert.ok(args.includes("--read-only"));
  assert.ok(args.includes("--cap-drop=ALL"));
  assert.ok(args.includes("--memory=1024m"));
  assert.ok(args.includes("--memory-reservation=512m"));
  assert.equal(args.includes("--storage-opt"), false);
  assert.ok(args.includes("NPM_CONFIG_CACHE=/workspace/.nexpulse/npm-cache"));
  assert.ok(args.includes("NPM_CONFIG_PREFIX=/workspace/.nexpulse/npm-global"));
  assert.ok(args.includes(
    "PATH=/workspace/.nexpulse/npm-global/bin:/workspace/.nexpulse/python/bin:/workspace/.nexpulse/gem/bin:/workspace/.nexpulse/cargo/bin:/workspace/.nexpulse/go/bin:/workspace/.nexpulse/dotnet/tools:/workspace/.nexpulse/composer/vendor/bin:/opt/cargo/bin:/usr/local/go/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
  ));
  assert.ok(args.includes("GOPATH=/workspace/.nexpulse/go"));
  assert.ok(args.includes("CARGO_HOME=/workspace/.nexpulse/cargo"));
  assert.ok(args.includes("GRADLE_USER_HOME=/workspace/.nexpulse/gradle"));
  assert.ok(args.includes("NUGET_PACKAGES=/workspace/.nexpulse/nuget"));
  assert.equal(args.at(-1), "bash");
  assert.ok(args.includes("--cpus=2"));
  assert.ok(args.includes("--pids-limit=256"));
  assert.ok(args.includes("--workdir"));
  assert.ok(args.includes("/workspace"));
  assert.ok(args.includes(
    "type=bind,source=C:\\NexPulse\\workspaces\\user\\project,target=/workspace",
  ));
  const expectedUid = typeof process.getuid === "function" ? process.getuid() : 10001;
  const expectedGid = typeof process.getgid === "function" ? process.getgid() : 10001;
  assert.equal(args[args.indexOf("--user") + 1], `${expectedUid}:${expectedGid}`);
  assert.equal(args.includes("--privileged"), false);
  assert.equal(args.includes("--volume"), false);
});

test("container names and workspace paths reject unsafe values", () => {
  assert.equal(containerNameForSocket("socket/id"), "nexpulse-terminal-socketid");
  assert.throws(() => containerNameForSocket("///"));
  assert.throws(() => createContainerArgs({
    root: "C:\\workspace",
    name: "safe",
    image: "trusted;docker run attacker",
    userId,
    projectId,
  }));
  assert.throws(() => createContainerArgs({
    root: "C:\\workspace",
    name: "safe",
    userId,
    projectId: "../../other",
  }));
  assert.equal(
    __workspaceSyncTestUtils.normalizeWorkspacePath("src\\main.js"),
    "src/main.js",
  );
  assert.throws(() => __workspaceSyncTestUtils.normalizeWorkspacePath("../secret"));
  assert.throws(() => __workspaceSyncTestUtils.normalizeWorkspacePath("C:\\secret"));
});

test("production bridge networking requires deployment-managed egress", () => {
  assert.equal(resolveTerminalNetwork({ NODE_ENV: "development" }), "bridge");
  assert.equal(resolveTerminalNetwork({ NODE_ENV: "production" }), "none");
  assert.throws(
    () => resolveTerminalNetwork({
      NODE_ENV: "production",
      NEXPULSE_TERMINAL_NETWORK: "bridge",
    }),
    /deployment-managed terminal egress controls/,
  );
  assert.equal(
    resolveTerminalNetwork({
      NODE_ENV: "production",
      NEXPULSE_TERMINAL_NETWORK: "bridge",
      NEXPULSE_TERMINAL_EGRESS_POLICY: "deployment-managed",
    }),
    "bridge",
  );
});

test("terminal shell selection is validated against the supported list", () => {
  const base = {
    root: "C:\\NexPulse\\workspaces\\user\\project",
    name: "nexpulse-terminal-safe-id",
    userId,
    projectId,
    env: { NODE_ENV: "development" },
  };
  assert.equal(createContainerArgs({ ...base, shell: "zsh" }).at(-1), "zsh");
  assert.equal(createContainerArgs({ ...base, shell: "bash" }).at(-1), "bash");
  assert.throws(() => createContainerArgs({ ...base, shell: "bash -c evil" }), /Unsupported terminal shell/);
  assert.throws(() => createContainerArgs({ ...base, shell: "--privileged" }), /Unsupported terminal shell/);
});

test("terminal container stop reports success when the container stops cleanly", async () => {
  const calls = [];
  const stopped = await stopContainer("nexpulse-terminal-socket1", console, async (cmd, args) => {
    calls.push({ cmd, args });
    return { stdout: "" };
  });

  assert.equal(stopped, true);
  assert.deepEqual(calls, [
    { cmd: "docker", args: ["stop", "--time", "2", "nexpulse-terminal-socket1"] },
  ]);
});

test("terminal container stop treats an already stopped container as cleaned up", async () => {
  const stopped = await stopContainer("nexpulse-terminal-socket1", console, async () => {
    throw new Error("Error response from daemon: Container nexpulse-terminal-socket1 is not running");
  });

  assert.equal(stopped, true);
});

test("terminal container stop force removes the container when a graceful stop fails", async () => {
  const calls = [];
  const stopped = await stopContainer("nexpulse-terminal-socket1", console, async (cmd, args) => {
    calls.push({ cmd, args });
    if (args[0] === "stop") throw new Error("Error response from daemon: timed out");
    return { stdout: "" };
  });

  assert.equal(stopped, true);
  assert.deepEqual(calls.map((call) => call.args), [
    ["stop", "--time", "2", "nexpulse-terminal-socket1"],
    ["rm", "-f", "nexpulse-terminal-socket1"],
  ]);
});

test("terminal container stop reports failure when cleanup cannot stop the container", async () => {
  const stopped = await stopContainer("nexpulse-terminal-socket1", console, async () => {
    throw new Error("Error response from daemon: connection refused");
  });

  assert.equal(stopped, false);
});

test("terminal container stop reports failure when the docker CLI is missing", async () => {
  const stopped = await stopContainer("nexpulse-terminal-socket1", console, async () => {
    const error = new Error("spawn docker ENOENT");
    error.code = "ENOENT";
    throw error;
  });

  assert.equal(stopped, false);
});

test("terminal container stop is a successful no-op without a container name", async () => {
  const stopped = await stopContainer("", console, async () => {
    throw new Error("cleanup should not run without a container name");
  });

  assert.equal(stopped, true);
});test("terminal egress policy denies outbound network access without a container network", () => {
  assert.deepEqual(resolveTerminalEgressPolicy({ NODE_ENV: "production", NEXPULSE_TERMINAL_NETWORK: "none" }), {
    network: "none",
    egressPolicy: "deny-all",
    deploymentManaged: false,
  });
});

test("terminal egress policy permits bridge networking only for development or deployment-managed production", () => {
  assert.equal(resolveTerminalEgressPolicy({ NODE_ENV: "development", NEXPULSE_TERMINAL_NETWORK: "bridge" }).egressPolicy, "bridge");
  assert.equal(
    resolveTerminalEgressPolicy({
      NODE_ENV: "production",
      NEXPULSE_TERMINAL_NETWORK: "bridge",
      NEXPULSE_TERMINAL_EGRESS_POLICY: "deployment-managed",
    }).egressPolicy,
    "deployment-managed",
  );
  assert.throws(
    () => resolveTerminalEgressPolicy({ NODE_ENV: "production", NEXPULSE_TERMINAL_NETWORK: "bridge" }),
    /deployment-managed terminal egress controls/,
  );
});

test("Windows workspace mounts are made writable before package installs", async () => {
  const calls = [];
  await prepareWorkspaceMount("C:\\NexPulse\\workspaces\\user\\project", async (cmd, args) => {
    calls.push({ cmd, args });
  }, "win32");

  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, "docker");
  assert.equal(calls[0].args.includes("chmod"), true);
  assert.equal(calls[0].args.at(-2), "a+rwx");
  assert.equal(calls[0].args.at(-1), "/workspace");
  assert.equal(calls[0].args.includes("--network"), true);
  assert.equal(calls[0].args[calls[0].args.indexOf("--network") + 1], "none");
});

test("terminal container storage quota is opt-in so Docker Desktop can start the shell", () => {
  const enabled = createContainerArgs({
    root: "C:\\NexPulse\\workspaces\\user\\project",
    name: "nexpulse-terminal-safe-id",
    userId,
    projectId,
    env: { NODE_ENV: "development", NEXPULSE_TERMINAL_STORAGE_OPT: "true" },
  });

  assert.ok(enabled.includes("--storage-opt"));
  assert.ok(enabled.includes("size=2G"));
});

test("terminal container args enforce isolation defaults without Docker socket access", () => {
  const args = createContainerArgs({
    root: "C:\\NexPulse\\workspaces\\user\\project",
    name: "nexpulse-terminal-safe-id",
    userId,
    projectId,
    env: { NODE_ENV: "development" },
  });

  assert.equal(args.includes("--read-only"), true);
  assert.equal(args.includes("--cap-drop=ALL"), true);
  assert.equal(args.includes("--security-opt=no-new-privileges:true"), true);
  assert.equal(args.includes("--privileged"), false);
  assert.equal(JSON.stringify(args).includes("/var/run/docker.sock"), false);
  assert.equal(args.includes("--network"), true);
});