import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const IMAGE_RE = /^[a-z0-9][a-z0-9._/:@-]*$/i;

export const TERMINAL_IMAGE =
  process.env.NEXPULSE_TERMINAL_IMAGE || "nexpulse-terminal:dev";

export const resolveTerminalNetwork = (env = process.env) => {
  const network =
    env.NEXPULSE_TERMINAL_NETWORK ||
    (env.NODE_ENV === "production" ? "none" : "bridge");
  if (!["bridge", "none"].includes(network)) {
    throw new Error("Terminal container network must be bridge or none");
  }
  if (
    env.NODE_ENV === "production" &&
    network === "bridge" &&
    env.NEXPULSE_TERMINAL_EGRESS_POLICY !== "deployment-managed"
  ) {
    throw new Error(
      "Production bridge networking requires deployment-managed terminal egress controls",
    );
  }
  return network;
};

export const TERMINAL_SHELLS = Object.freeze(["bash", "zsh", "sh"]);

export const normalizeTerminalShell = (value) => {
  const shell = String(value || "bash").trim().toLowerCase();
  if (!TERMINAL_SHELLS.includes(shell)) {
    throw new Error("Unsupported terminal shell. Choose bash, zsh, or sh.");
  }
  return shell;
};

export const containerNameForSocket = (socketId) => {
  const suffix = String(socketId).replace(/[^a-zA-Z0-9_.-]/g, "").toLowerCase();
  if (!suffix) throw new Error("Invalid terminal socket id");
  return `nexpulse-terminal-${suffix}`;
};

export const resolveTerminalEgressPolicy = (env = process.env) => {
  const network = resolveTerminalNetwork(env);
  const egressPolicy = String(env.NEXPULSE_TERMINAL_EGRESS_POLICY || "").trim().toLowerCase();
  const deploymentManaged = egressPolicy === "deployment-managed";
  if (network === "none") {
    return { network, egressPolicy: "deny-all", deploymentManaged };
  }
  if (env.NODE_ENV === "production" && !deploymentManaged) {
    throw new Error("Production bridge networking requires deployment-managed terminal egress controls");
  }
  return { network, egressPolicy: deploymentManaged ? "deployment-managed" : "bridge", deploymentManaged };
};

export const readContainerResourceConfig = (env = process.env) => {
  const memoryMb = Number(env.NEXPULSE_TERMINAL_CONTAINER_MEMORY_MB || 1024);
  const cpus = Number(env.NEXPULSE_TERMINAL_CONTAINER_CPUS || 2);
  const pidsLimit = Number(env.NEXPULSE_TERMINAL_CONTAINER_PIDS || 256);
  const storageLimitGb = Number(env.NEXPULSE_TERMINAL_CONTAINER_STORAGE_GB || 2);
  if (
    !Number.isSafeInteger(memoryMb) || memoryMb < 128 || memoryMb > 1048576 ||
    !Number.isFinite(cpus) || cpus < 0.1 || cpus > 64 ||
    !Number.isSafeInteger(pidsLimit) || pidsLimit < 16 || pidsLimit > 100000 ||
    !Number.isSafeInteger(storageLimitGb) || storageLimitGb < 1 || storageLimitGb > 100
  ) {
    throw new Error("Invalid terminal container resource limits");
  }
  return {
    memoryMb,
    cpus,
    cpuMillicores: Math.round(cpus * 1000),
    pidsLimit,
    storageLimitGb,
  };
};

export const createContainerArgs = ({
  root,
  name,
  image = TERMINAL_IMAGE,
  projectId,
  userId,
  reservationId = "",
  instanceId = "",
  shell = "bash",
  env = process.env,
}) => {
  if (!IMAGE_RE.test(image)) throw new Error("Invalid terminal container image name");
  if (!root || !name) throw new Error("Terminal container root and name are required");
  if (!/^[a-f0-9]{24}$/i.test(String(projectId || "")) || !/^[a-f0-9]{24}$/i.test(String(userId || ""))) {
    throw new Error("Terminal container requires an authorized project and user");
  }
  const terminalShell = normalizeTerminalShell(shell);
  const { network } = resolveTerminalEgressPolicy(env);
  const containerUid = typeof process.getuid === "function" ? process.getuid() : 10001;
  const containerGid = typeof process.getgid === "function" ? process.getgid() : 10001;
  const { memoryMb, cpus, pidsLimit, storageLimitGb } = readContainerResourceConfig(env);
  const memoryReservationMb = Math.max(128, Math.floor(memoryMb / 2));
  const storageOptEnabled = ["1", "true"].includes(
    String(env.NEXPULSE_TERMINAL_STORAGE_OPT || "").trim().toLowerCase(),
  );
  const extraLabels = [];
  if (reservationId) extraLabels.push("--label", `com.nexpulse.reservation-id=${reservationId}`);
  if (instanceId) extraLabels.push("--label", `com.nexpulse.instance-id=${instanceId}`);
  return [
    "run",
    "--rm",
    "--interactive",
    "--tty",
    "--name",
    name,
    "--label",
    "com.nexpulse.managed=true",
    "--label",
    `com.nexpulse.user-id=${userId}`,
    "--label",
    `com.nexpulse.project-id=${projectId}`,
    ...extraLabels,
    "--workdir",
    "/workspace",
    "--mount",
    `type=bind,source=${root},target=/workspace`,
    "--read-only",
    "--tmpfs",
    "/tmp:rw,nosuid,nodev,size=1024m",
    "--tmpfs",
    `/home/nexpulse:rw,nosuid,nodev,size=256m,uid=${containerUid},gid=${containerGid}`,
    ...(storageOptEnabled ? ["--storage-opt", `size=${storageLimitGb}G`] : []),
    `--memory=${memoryMb}m`,
    `--memory-reservation=${memoryReservationMb}m`,
    `--cpus=${cpus}`,
    `--pids-limit=${pidsLimit}`,
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges:true",
    "--network",
    network,
    "--user",
    `${containerUid}:${containerGid}`,
    ...[
      "HOME=/home/nexpulse",
      "TERM=xterm-256color",
      "COLORTERM=truecolor",
      "LANG=C.UTF-8",
      "LC_ALL=C.UTF-8",
      "PATH=/workspace/.nexpulse/npm-global/bin:/workspace/.nexpulse/python/bin:/workspace/.nexpulse/gem/bin:/workspace/.nexpulse/cargo/bin:/workspace/.nexpulse/go/bin:/workspace/.nexpulse/dotnet/tools:/workspace/.nexpulse/composer/vendor/bin:/opt/cargo/bin:/usr/local/go/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
      "NPM_CONFIG_CACHE=/workspace/.nexpulse/npm-cache",
      "NPM_CONFIG_PREFIX=/workspace/.nexpulse/npm-global",
      "NPM_CONFIG_UPDATE_NOTIFIER=false",
      "NPM_CONFIG_FUND=false",
      "NPM_CONFIG_PYTHON=python3",
      "COREPACK_HOME=/workspace/.nexpulse/corepack",
      "COREPACK_ENABLE_DOWNLOAD_PROMPT=0",
      "YARN_CACHE_FOLDER=/workspace/.nexpulse/yarn-cache",
      "npm_config_store_dir=/workspace/.nexpulse/pnpm-store",
      "GOPATH=/workspace/.nexpulse/go",
      "GOCACHE=/workspace/.nexpulse/go-cache",
      "GOMODCACHE=/workspace/.nexpulse/go-mod",
      "CARGO_HOME=/workspace/.nexpulse/cargo",
      "RUSTUP_HOME=/opt/rustup",
      "MAVEN_OPTS=-Dmaven.repo.local=/workspace/.nexpulse/m2/repository",
      "GRADLE_USER_HOME=/workspace/.nexpulse/gradle",
      "DOTNET_CLI_HOME=/workspace/.nexpulse/dotnet",
      "NUGET_PACKAGES=/workspace/.nexpulse/nuget",
      "DOTNET_NOLOGO=1",
      "DOTNET_CLI_TELEMETRY_OPTOUT=1",
      "DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1",
      "PIP_CACHE_DIR=/workspace/.nexpulse/pip-cache",
      "PIP_USER=1",
      "PIP_BREAK_SYSTEM_PACKAGES=1",
      "PYTHONUSERBASE=/workspace/.nexpulse/python",
      "PIP_DISABLE_PIP_VERSION_CHECK=1",
      "GOBIN=/workspace/.nexpulse/go/bin",
      "GEM_HOME=/workspace/.nexpulse/gem",
      "COMPOSER_HOME=/workspace/.nexpulse/composer",
      "COMPOSER_CACHE_DIR=/workspace/.nexpulse/composer-cache",
      "XDG_CACHE_HOME=/workspace/.nexpulse/home-cache",
      "GIT_CONFIG_COUNT=4",
      "GIT_CONFIG_KEY_0=safe.directory",
      "GIT_CONFIG_VALUE_0=*",
      "GIT_CONFIG_KEY_1=init.defaultBranch",
      "GIT_CONFIG_VALUE_1=main",
      "GIT_CONFIG_KEY_2=user.name",
      "GIT_CONFIG_VALUE_2=NexPulse",
      "GIT_CONFIG_KEY_3=user.email",
      "GIT_CONFIG_VALUE_3=dev@nexpulse.local",
    ].flatMap((entry) => ["--env", entry]),
    image,
    terminalShell,
  ];
};

export const prepareWorkspaceMount = async (root, exec = execFileAsync, platform = process.platform) => {
  if (platform !== "win32" || !root) return;
  try {
    await exec(
      "docker",
      [
        "run",
        "--rm",
        "--user",
        "0:0",
        "--network",
        "none",
        "--mount",
        `type=bind,source=${root},target=/workspace`,
        "--entrypoint",
        "chmod",
        TERMINAL_IMAGE,
        "a+rwx",
        "/workspace",
      ],
      { timeout: 20000, windowsHide: true },
    );
  } catch (error) {
    console.warn(`[terminal-container] workspace permission helper skipped: ${error.message}`);
  }
};

const DOCKER_STOP_TIMEOUT_MS = 5000;

const isStoppedContainerError = (error) =>
  /no such container|not found|is not running|does not exist/i.test(
    String(error?.stderr || error?.message || ""),
  );

export const stopContainer = async (name, logger = console, exec = execFileAsync) => {
  if (!name) return true;
  const run = async (args) =>
    exec("docker", args, { timeout: DOCKER_STOP_TIMEOUT_MS, windowsHide: true });
  try {
    await run(["stop", "--time", "2", name]);
    return true;
  } catch (error) {
    if (isStoppedContainerError(error)) return true;
    if (error?.code === "ENOENT") {
      logger.warn("[terminal-container] Docker CLI unavailable during cleanup");
      return false;
    }
    logger.warn(`[terminal-container] cleanup failed for ${name}: ${error.message}`);
    try {
      await run(["rm", "-f", name]);
      return true;
    } catch (removeError) {
      if (isStoppedContainerError(removeError)) return true;
      logger.warn(`[terminal-container] forced cleanup failed for ${name}: ${removeError.message}`);
      return false;
    }
  }
};

export const inspectContainerRuntime = async (image = TERMINAL_IMAGE) => {
  if (!IMAGE_RE.test(image)) throw new Error("Invalid terminal container image name");
  const runtime = await execFileAsync("docker", ["info", "--format", "{{.OSType}}"], {
    timeout: 5000,
    windowsHide: true,
  });
  if (runtime.stdout.trim() !== "linux") {
    throw new Error("The NexPulse terminal requires a Linux Docker container runtime");
  }
  await execFileAsync("docker", ["image", "inspect", image], {
    timeout: 5000,
    windowsHide: true,
  });
  return true;
};

export const listManagedContainers = async () => {
  try {
    const result = await execFileAsync(
      "docker",
      [
        "ps",
        "--filter",
        "label=com.nexpulse.managed=true",
        "--format",
        '{{.Names}}\t{{.Label "com.nexpulse.reservation-id"}}\t{{.Label "com.nexpulse.user-id"}}\t{{.Label "com.nexpulse.project-id"}}\t{{.Label "com.nexpulse.instance-id"}}',
      ],
      { timeout: 5000, windowsHide: true },
    );
    return result.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name, reservationId = "", userId = "", projectId = "", instanceId = ""] = line.split("\t");
        return { name, reservationId, userId, projectId, instanceId };
      });
  } catch {
    return [];
  }
};

export const inspectManagedContainers = async () => {
  try {
    const result = await execFileAsync(
      "docker",
      [
        "stats",
        "--no-stream",
        "--format",
        "{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.PIDs}}",
      ],
      { timeout: 5000, windowsHide: true },
    );
    return result.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith("nexpulse-terminal-"))
      .map((line) => {
        const [name, cpu, memory, pids] = line.split("\t");
        return { name, cpu, memory, pids: Number.parseInt(pids, 10) || 0 };
      });
  } catch {
    return [];
  }
};