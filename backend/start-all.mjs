import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServiceSupervisor, readSupervisorConfig } from "./serviceSupervisor.mjs";
import { buildServicePlan } from "./servicePlan.mjs";
import { isTerminalEnabled } from "./shared/src/terminal/terminalAvailability.js";

const BACKEND_DIR = path.dirname(fileURLToPath(import.meta.url));

// The terminal sandbox needs Docker; hosted deployments disable it with
// NEXPULSE_TERMINAL_ENABLED=false and then skip its image build and process.
const terminalEnabled = isTerminalEnabled();
const { services: SERVICES, gateway: GATEWAY, requiresTerminalImage } =
  buildServicePlan({ terminalEnabled, backendDir: BACKEND_DIR });

const buildTerminalImage = () => {
  const image = process.env.NEXPULSE_TERMINAL_IMAGE || "nexpulse-terminal:dev";
  const terminalDir = path.join(BACKEND_DIR, "services", "terminal");
  console.log(`[start-all] Building terminal sandbox image ${image}`);
  const args = ["build", "--tag", image, "--file", path.join(terminalDir, "Dockerfile")];
  if (process.env.NEXPULSE_APT_MIRROR) {
    args.push("--build-arg", `APT_MIRROR=${process.env.NEXPULSE_APT_MIRROR}`);
  }
  args.push(terminalDir);
  const result = spawnSync("docker", args, {
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Terminal sandbox image build failed with exit code ${result.status}`);
  }
};

const buildTerminalImageIfNeeded = () => {
  if (!requiresTerminalImage) {
    console.log(
      "[start-all] Terminal disabled (NEXPULSE_TERMINAL_ENABLED=false); skipping sandbox image build",
    );
    return;
  }
  buildTerminalImage();
};

const spawnService = (service, { detached }) => {
  const child = spawn(process.execPath, ["src/index.js"], {
    cwd: service.dir,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
    windowsHide: true,
  });
  child.stdout.on("data", (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) {
      if (line) console.log(`[${service.name}] ${line}`);
    }
  });
  child.stderr.on("data", (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) {
      if (line) console.error(`[${service.name}] ${line}`);
    }
  });
  return child;
};

const main = async () => {
  let supervisor;
  let stopRequest = null;
  const onSignal = (signal) => {
    supervisor?.requestStop(signal, 0);
    void supervisor?.shutdown(0);
  };
  const onFatal = (error) => {
    const fatalError = error instanceof Error ? error : new Error(String(error));
    console.error(`[start-all] Fatal process error: ${fatalError.message}`);
    supervisor?.requestStop(fatalError, 1);
    void supervisor?.shutdown(1);
  };
  const onSigint = () => onSignal("SIGINT");
  const onSigterm = () => onSignal("SIGTERM");
  const onSigbreak = () => onSignal("SIGBREAK");
  const onUnhandledRejection = (error) => onFatal(error);

  process.on("SIGINT", onSigint);
  process.on("SIGTERM", onSigterm);
  if (process.platform === "win32") process.on("SIGBREAK", onSigbreak);
  process.on("uncaughtException", onFatal);
  process.on("unhandledRejection", onUnhandledRejection);

  try {
    const config = readSupervisorConfig();
    supervisor = createServiceSupervisor({
      services: SERVICES,
      gateway: GATEWAY,
      spawnChild: spawnService,
      config,
    });

    buildTerminalImageIfNeeded();
    await supervisor.start();
    const terminalNote = requiresTerminalImage ? "terminal:8005" : "terminal disabled";
    console.log(
      `[start-all] All NexPulse backend services are ready (gateway:8000, auth:8001, project:8002, file:8003, AI:8004, ${terminalNote}).`,
    );

    stopRequest = await supervisor.waitForStop();
    const exitCode = await supervisor.shutdown(stopRequest.exitCode);
    process.exitCode = exitCode;
    if (stopRequest.reason instanceof Error) {
      console.error(`[start-all] Stack stopped: ${stopRequest.reason.message}`);
    }
  } catch (error) {
    supervisor?.requestStop(error, 1);
    const exitCode = await supervisor?.shutdown(1);
    process.exitCode = exitCode ?? 1;
    console.error(`[start-all] Startup failed: ${error.message}`);
  } finally {
    process.off("SIGINT", onSigint);
    process.off("SIGTERM", onSigterm);
    if (process.platform === "win32") process.off("SIGBREAK", onSigbreak);
    process.off("uncaughtException", onFatal);
    process.off("unhandledRejection", onUnhandledRejection);
  }
};

void main();
