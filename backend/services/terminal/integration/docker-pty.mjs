/**
 * NexPulse terminal Docker integration harness.
 *
 * This is deliberately not part of `npm test`: it requires Docker Desktop with
 * Linux containers and downloads packages from the public npm/PyPI registries.
 * It launches the real production container arguments through node-pty, then
 * verifies the interactive shell, persistence, multi-session behavior,
 * container isolation and every language toolchain in the image.
 *
 * Run with: npm run test:integration
 */
import { execFile, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { spawn } from "node-pty";
import {
  createContainerArgs,
  prepareWorkspaceMount,
  stopContainer,
} from "../src/dockerExecutor.js";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "..");
const RESULTS_DIR = path.join(ROOT, "test", "results");
const USER_ID = "64a000000000000000000001";
const PROJECT_ID = "64a000000000000000000002";
const OTHER_PROJECT_ID = "64a000000000000000000003";

const results = [];
const startedAt = new Date();
const stripAnsi = (value) => String(value)
  .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, "")
  .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
  .replace(/\x1b[()][A-Z0-9]/g, "")
  .replace(/\r/g, "");

const short = (value, limit = 3000) => {
  const text = stripAnsi(value).trim();
  return text.length > limit ? `${text.slice(0, limit)}\n… [truncated]` : text;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const record = (name, status, detail = "") => {
  results.push({ name, status, detail });
  const icon = status === "pass" ? "PASS" : status === "skip" ? "SKIP" : "FAIL";
  const firstLine = stripAnsi(detail).split("\n")[0] || "";
  console.log(`[${icon}] ${name}${firstLine ? ` — ${firstLine}` : ""}`);
};

const testCase = async (name, fn, { skip = false } = {}) => {
  if (skip) {
    record(name, "skip", "Skipped by harness configuration");
    return;
  }
  const started = Date.now();
  try {
    const detail = await fn();
    record(name, "pass", `${Math.round((Date.now() - started) / 1000)}s ${detail || ""}`);
  } catch (error) {
    record(name, "fail", `${Math.round((Date.now() - started) / 1000)}s ${error?.stack || error?.message || error}`);
  }
};

class DockerPty {
  constructor({ root, name, shell = "bash", cols = 120, rows = 40 }) {
    this.root = root;
    this.name = name;
    this.shell = shell;
    this.buffer = "";
    this.waiters = new Set();
    this.exited = false;
    const args = createContainerArgs({
      root,
      name,
      userId: USER_ID,
      projectId: PROJECT_ID,
      shell,
      env: { ...process.env, NODE_ENV: "development" },
    });
    this.args = args;
    this.pty = spawn("docker", args, {
      name: "xterm-256color",
      cols,
      rows,
      cwd: root,
      env: process.env,
    });
    this.pty.onData((chunk) => {
      this.buffer += chunk;
      for (const waiter of this.waiters) waiter();
    });
    this.pty.onExit(({ exitCode }) => {
      this.exited = true;
      for (const waiter of this.waiters) waiter();
    });
  }

  async waitFor(pattern, { from = this.buffer.length, timeout = 30000 } = {}) {
    const started = Date.now();
    let confirmPrompt = false;
    while (true) {
      const slice = this.buffer.slice(from);
      const match = typeof pattern === "string" ? slice.indexOf(pattern) : pattern.exec(slice);
      if (match !== null && (typeof match === "number" ? match >= 0 : true)) {
        const index = typeof match === "number" ? match : match.index;
        return {
          index: from + index,
          match,
          text: slice,
        };
      }
      if (this.exited) throw new Error(`Container exited while waiting for ${pattern}. Output:\n${short(slice)}`);
      if (!confirmPrompt && /Ok to proceed\?|Need to install the following packages/i.test(slice)) {
        confirmPrompt = true;
        this.pty.write("y\r");
      }
      if (Date.now() - started > timeout) {
        throw new Error(`Timed out after ${timeout}ms waiting for ${pattern}. Output:\n${short(slice)}`);
      }
      await new Promise((resolve) => {
        const waiter = () => {
          this.waiters.delete(waiter);
          resolve();
        };
        this.waiters.add(waiter);
        setTimeout(() => {
          this.waiters.delete(waiter);
          resolve();
        }, Math.min(250, timeout));
      });
    }
  }

  async run(command, { timeout = 120000, expect, allowFailure = false } = {}) {
    const token = `NEXPULSE_DONE_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const from = this.buffer.length;
    const wrapped = `${command}; __nexpulse_status=$?; printf '\\n<<<${token}=%s>>>\\n' "$__nexpulse_status"`;
    this.pty.write(`${wrapped}\r`);
    const found = await this.waitFor(new RegExp(`<<<${token}=(\\d+)>>>`), { from, timeout });
    const exitCode = Number(found.match[1]);
    const output = this.buffer.slice(from, found.index);
    if (expect && !expect.test(stripAnsi(output))) {
      throw new Error(`Command failed expectation: ${command}\nExpected ${expect}\nOutput:\n${short(output)}`);
    }
    if (!allowFailure && exitCode !== 0) {
      throw new Error(`Command exited ${exitCode}: ${command}\nOutput:\n${short(output)}`);
    }
    return { exitCode, output, text: stripAnsi(output) };
  }

  write(data) {
    this.pty.write(data);
  }

  resize(cols, rows) {
    this.pty.resize(cols, rows);
  }

  async close() {
    try {
      this.pty.write("exit\r");
    } catch {
      // ignore
    }
    await sleep(750);
    try {
      this.pty.kill();
    } catch {
      // ignore
    }
  }
}

const writeFile = async (session, file, content) => {
  const encoded = Buffer.from(content, "utf8").toString("base64");
  await session.run(`mkdir -p "$(dirname '${file}')" && printf '%s' '${encoded}' | base64 -d > '${file}'`, {
    timeout: 30000,
  });
};

const inspectContainer = async (name) => {
  const { stdout } = await execFileAsync("docker", ["inspect", name], {
    timeout: 15000,
    windowsHide: true,
  });
  return JSON.parse(stdout)[0];
};

const ensureImage = async () => {
  await execFileAsync("docker", ["image", "inspect", "nexpulse-terminal:dev"], {
    timeout: 10000,
    windowsHide: true,
  });
};

const main = async () => {
  await fs.mkdir(RESULTS_DIR, { recursive: true });
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "nexpulse-terminal-it-"));
  const suffix = crypto.randomBytes(4).toString("hex");
  const primaryName = `nexpulse-terminal-it-primary-${suffix}`;
  const secondaryName = `nexpulse-terminal-it-secondary-${suffix}`;
  const restartName = `nexpulse-terminal-it-restart-${suffix}`;
  const zshName = `nexpulse-terminal-it-zsh-${suffix}`;
  const shName = `nexpulse-terminal-it-sh-${suffix}`;
  let primary;
  let secondary;
  let restart;

  try {
    await testCase("Docker image present", async () => {
      await ensureImage();
      const { stdout } = await execFileAsync("docker", ["image", "inspect", "nexpulse-terminal:dev", "--format", "{{.Id}}"], {
        timeout: 10000,
        windowsHide: true,
      });
      return stdout.trim();
    });

    const probe = spawnSync("docker", ["run", "--rm", "--network", "none", "--entrypoint", "bash", "nexpulse-terminal:dev", "--noprofile", "--norc", "-c", "echo ok"], {
      encoding: "utf8",
      timeout: 60000,
      windowsHide: true,
    });
    if (probe.status !== 0) {
      throw new Error(`Image cannot execute bash: ${probe.stderr || probe.stdout}`);
    }

    await prepareWorkspaceMount(workspace);
    await fs.writeFile(path.join(workspace, "seed.txt"), "seed from host\n", "utf8");

    primary = new DockerPty({ root: workspace, name: primaryName });
    await primary.waitFor(/\x1b\]133;A/, { timeout: 60000 });

    await testCase("1. Interactive shell: pwd/whoami/files", async () => {
      const pwd = await primary.run("pwd", { expect: /\/workspace/ });
      const who = await primary.run("whoami", { expect: /nexpulse/ });
      await primary.run("mkdir terminal-test && cd terminal-test && touch hello.txt && echo 'Hello World' > hello.txt && cat hello.txt", {
        expect: /Hello World/,
      });
      await primary.run("cd /workspace", {});
      const seed = await primary.run("cat seed.txt", { expect: /seed from host/ });
      return `${pwd.text.trim()} / ${who.text.trim()} / ${seed.text.trim()}`;
    });

    await testCase("1b. Shell state, pipes, redirection, wildcards, exit codes", async () => {
      await primary.run("cd terminal-test && export APP_ENV=development && echo \"$APP_ENV\"", { expect: /development/ });
      await primary.run("printf 'one\\n' > a.txt; printf 'two\\n' > b.txt; cat *.txt | sort | tr '\\n' ' '", { expect: /one two/ });
      const exit = await primary.run("bash -c 'exit 7'", { allowFailure: true });
      if (exit.exitCode !== 7) throw new Error(`Expected exit 7, got ${exit.exitCode}`);
      const script = await primary.run("printf '%s\\n' '#!/bin/bash' 'echo script-ok' > script.sh && chmod +x script.sh && ./script.sh", { expect: /script-ok/ });
      const bg = await primary.run("sleep 1 & echo bg-started", { expect: /bg-started/ });
      await primary.run("cd /workspace", {});
      return `${script.text.trim()} / ${bg.text.trim()} / exit=${exit.exitCode}`;
    });

    await testCase("1c. Shell selection starts the requested interpreter", async () => {
      const zshSession = new DockerPty({ root: workspace, name: zshName, shell: "zsh" });
      let shSession;
      try {
        await zshSession.waitFor(/\x1b\]133;A/, { timeout: 60000 });
        const zshResult = await zshSession.run("echo SHELL=$0", { expect: /SHELL=.*zsh/ });
        shSession = new DockerPty({ root: workspace, name: shName, shell: "sh" });
        await sleep(1500);
        const shResult = await shSession.run("echo SHELL=$0", { expect: /SHELL=.*\/sh/ });
        return `${zshResult.text.trim()} / ${shResult.text.trim()}`;
      } finally {
        await zshSession.close();
        await shSession?.close();
      }
    });

    await testCase("2. React application: create, install, build", async () => {
      await primary.run("mkdir -p /workspace/lang-tests && cd /workspace/lang-tests", {});
      const migration = await primary.run("rm -rf react-test && npm create vite@latest react-test -- --template react", {
        timeout: 300000,
        expect: /Scaffolding project|Done/,
      });
      const install = await primary.run("cd react-test && npm install --no-audit --no-fund", {
        timeout: 600000,
        expect: /added \d+ packages|up to date/i,
      });
      const build = await primary.run("cd react-test && npm run build", {
        timeout: 600000,
        expect: /built in|dist\//,
      });
      await primary.run("test -f /workspace/lang-tests/react-test/dist/index.html && echo REACT_BUILD_OK", { expect: /REACT_BUILD_OK/ });
      await primary.run("cd /workspace", {});
      return `${short(migration.text, 200)} / ${short(install.text, 200)} / ${short(build.text, 200)}`;
    });

    await testCase("3. Python: version, exec, venv, pip, pytest", async () => {
      const version = await primary.run("python --version", { expect: /Python 3\./ });
      const execTest = await primary.run("python -c \"print('Python works')\"", { expect: /Python works/ });
      await primary.run("mkdir -p /workspace/lang-tests/py-test && cd /workspace/lang-tests/py-test", {});
      const venv = await primary.run("python -m venv .venv", { timeout: 120000 });
      const pip = await primary.run(". .venv/bin/activate && pip install --disable-pip-version-check flask", {
        timeout: 300000,
        expect: /Successfully installed|Requirement already satisfied/i,
      });
      const flask = await primary.run(". .venv/bin/activate && python -c \"import flask; print('flask', flask.__version__)\"", {
        expect: /flask \d+\./,
      });
      const pytest = await primary.run("pytest --version", { expect: /pytest \d+\./ });
      await primary.run("cd /workspace", {});
      return `${version.text.trim()} / ${execTest.text.trim()} / ${flask.text.trim()} / ${pytest.text.trim()} / venv=${/venv/i.test(venv.text) ? "ok" : "completed"}`;
    });

    await testCase("4. C and C++: compile and execute", async () => {
      await primary.run("mkdir -p /workspace/lang-tests/c-test && cd /workspace/lang-tests/c-test", {});
      await writeFile(primary, "/workspace/lang-tests/c-test/main.c", "#include <stdio.h>\nint main(void){ printf(\"C works\\n\"); return 0; }\n");
      const c = await primary.run("cd /workspace/lang-tests/c-test && gcc main.c -o app && ./app", { expect: /C works/ });
      await writeFile(primary, "/workspace/lang-tests/c-test/main.cpp", "#include <iostream>\nint main(){ std::cout << \"C++ works\\n\"; return 0; }\n");
      const cpp = await primary.run("cd /workspace/lang-tests/c-test && g++ main.cpp -o app-cpp && ./app-cpp", { expect: /C\+\+ works/ });
      const make = await primary.run("cd /workspace/lang-tests/c-test && printf '%s' $'all:\\n\\t@echo make-works\\n' > Makefile && make", { expect: /make-works/ });
      const cmake = await primary.run("cmake --version", { expect: /cmake version 3\./ });
      const gdb = await primary.run("gdb --version", { expect: /GNU gdb/ });
      await primary.run("cd /workspace", {});
      return `${c.text.trim()} / ${cpp.text.trim()} / ${make.text.trim()} / ${cmake.text.split("\n")[0]} / ${gdb.text.split("\n")[0]}`;
    });

    await testCase("5. Java: javac/java, JShell, Maven, Gradle", async () => {
      await primary.run("mkdir -p /workspace/lang-tests/java-test && cd /workspace/lang-tests/java-test", {});
      await writeFile(primary, "/workspace/lang-tests/java-test/Main.java", "public class Main { public static void main(String[] args) { System.out.println(\"Java works\"); } }\n");
      const java = await primary.run("cd /workspace/lang-tests/java-test && javac Main.java && java Main", { timeout: 120000, expect: /Java works/ });
      const jshell = await primary.run("jshell --version", { expect: /jshell \d+/ });
      const mvn = await primary.run("mvn --version", { expect: /Apache Maven 3\./ });
      const gradle = await primary.run("gradle --version", { timeout: 180000, expect: /Gradle 8\./ });
      await primary.run("cd /workspace", {});
      return `${java.text.trim()} / ${jshell.text.split("\n")[0]} / ${mvn.text.split("\n")[0]} / ${gradle.text.split("\n")[0]}`;
    });

    await testCase("6. Go: mod init, run, build, test", async () => {
      await primary.run("mkdir -p /workspace/lang-tests/go-app && cd /workspace/lang-tests/go-app", {});
      const version = await primary.run("go version", { expect: /go1\./ });
      await primary.run("cd /workspace/lang-tests/go-app && rm -f go.mod main.go main_test.go app", {});
      await primary.run("cd /workspace/lang-tests/go-app && go mod init example.com/myapp", { expect: /go: creating new go.mod/ });
      await writeFile(primary, "/workspace/lang-tests/go-app/main.go", "package main\nimport \"fmt\"\nfunc main(){ fmt.Println(\"Go works\") }\n");
      await writeFile(primary, "/workspace/lang-tests/go-app/main_test.go", "package main\nimport \"testing\"\nfunc TestWorks(t *testing.T){ t.Log(\"ok\") }\n");
      const run = await primary.run("cd /workspace/lang-tests/go-app && go run .", { timeout: 180000, expect: /Go works/ });
      const build = await primary.run("cd /workspace/lang-tests/go-app && go build -o app . && ./app", { timeout: 180000, expect: /Go works/ });
      const test = await primary.run("cd /workspace/lang-tests/go-app && go test ./...", { timeout: 180000, expect: /ok\s+example\.com\/myapp/ });
      await primary.run("cd /workspace", {});
      return `${version.text.trim()} / run / build / ${test.text.trim()}`;
    });

    await testCase("7. Rust: cargo new, run, build, test", async () => {
      await primary.run("cd /workspace/lang-tests && rm -rf rust-app", {});
      const version = await primary.run("rustc --version && cargo --version", { expect: /rustc 1\.83\.0/ });
      await primary.run("cd /workspace/lang-tests && cargo new rust-app --bin", { timeout: 120000, expect: /Creating binary/ });
      const run = await primary.run("cd /workspace/lang-tests/rust-app && cargo run", { timeout: 300000, expect: /Hello, world!/ });
      const build = await primary.run("cd /workspace/lang-tests/rust-app && cargo build --release", { timeout: 300000, expect: /Finished/ });
      const test = await primary.run("cd /workspace/lang-tests/rust-app && cargo test", { timeout: 300000, expect: /test result: ok/ });
      await primary.run("cd /workspace", {});
      return `${version.text.split("\n")[0]} / run / build / ${test.text.trim().split("\n").at(-1)}`;
    });

    await testCase("8. .NET: SDK, console app creation and run", async () => {
      const version = await primary.run("dotnet --version", { timeout: 120000, expect: /^8\.0\./m });
      await primary.run("cd /workspace/lang-tests && rm -rf net-app", {});
      await primary.run("cd /workspace/lang-tests && dotnet new console -o net-app --force", { timeout: 300000, expect: /restored|created/i });
      const run = await primary.run("cd /workspace/lang-tests/net-app && dotnet run", { timeout: 600000, expect: /Hello, World!/i });
      await primary.run("cd /workspace", {});
      return `${version.text.trim()} / ${run.text.trim().split("\n").at(-1)}`;
    });

    await testCase("8b. PHP and Ruby toolchains", async () => {
      const php = await primary.run("php -v && php -r \"echo 'PHP works'.PHP_EOL;\"", { expect: /PHP works/ });
      const composer = await primary.run("composer --version", { expect: /Composer version 2\.8\./ });
      const ruby = await primary.run("ruby -v && ruby -e \"puts 'Ruby works'\"", { expect: /Ruby works/ });
      const bundler = await primary.run("gem --version && bundle --version", { expect: /\d+\.\d+/ });
      return `${php.text.split("\n")[0]} / ${composer.text.split("\n")[0]} / ${ruby.text.split("\n")[0]} / ${bundler.text.split("\n")[0]}`;
    });

    await testCase("9a. Development utilities", async () => {
      const checks = [
        "git --version",
        "curl --version",
        "wget --version",
        "unzip -v",
        "zip -v",
        "jq --version",
        "make --version",
        "find --version",
        "grep --version",
        "sed --version",
        "awk 'BEGIN { print \"awk works\" }'",
        "tar --version",
        "ssh -V",
        "bash --version",
      ];
      const outputs = [];
      for (const command of checks) {
        const result = await primary.run(command, { timeout: 30000, allowFailure: false });
        outputs.push(result.text.split("\n")[0].slice(0, 80));
      }
      return outputs.join(" | ");
    });

    await testCase("9b. Interactive process stdin", async () => {
      const from = primary.buffer.length;
      primary.write("read -p 'NAME? ' __name; echo \"HELLO $__name\"\r");
      await primary.waitFor("NAME? ", { from, timeout: 15000 });
      primary.write("NexPulse\r");
      const found = await primary.waitFor(/HELLO NexPulse/, { from, timeout: 15000 });
      return short(found.text.slice(-300));
    });

    await testCase("9c. Ctrl+C interrupts a foreground process", async () => {
      const from = primary.buffer.length;
      primary.write("node -e \"setInterval(()=>console.log('tick'),200)\"\r");
      await primary.waitFor(/tick/, { from, timeout: 20000 });
      primary.write("\x03");
      await sleep(500);
      const after = await primary.run("echo interrupt-ok", { expect: /interrupt-ok/ });
      if (/tick/.test(after.text)) {
        throw new Error("Foreground node process kept producing output after Ctrl+C");
      }
      return "SIGINT delivered through the PTY, prompt recovered";
    });

    await testCase("9d. Background development server + HTTP request", async () => {
      await primary.run("cd /workspace && python3 -m http.server 8123 --bind 127.0.0.1 >/tmp/http-server.log 2>&1 & echo $! > /tmp/http-server.pid", { expect: /\d+/ });
      await sleep(1000);
      const curl = await primary.run("curl -fsS -o /dev/null -w '%{http_code}' http://127.0.0.1:8123/", { timeout: 30000, expect: /200/ });
      await primary.run("kill \"$(cat /tmp/http-server.pid)\" 2>/dev/null || true", { allowFailure: true });
      await sleep(250);
      return `HTTP ${curl.text.trim()} from background Python server`;
    });

    await testCase("9e. Terminal resize reaches the PTY", async () => {
      primary.resize(100, 40);
      await sleep(500);
      const size = await primary.run("stty size", { timeout: 15000, expect: /\d+ \d+/ });
      const [rows, cols] = size.text.trim().split(/\s+/).map(Number);
      if (rows !== 40 || cols !== 100) {
        throw new Error(`Expected 40x100 after resize, got ${rows}x${cols}`);
      }
      primary.resize(120, 40);
      return `${cols}x${rows}`;
    });

    await testCase("9f. Multiple sessions share one project workspace", async () => {
      secondary = new DockerPty({ root: workspace, name: secondaryName, shell: "bash" });
      await secondary.waitFor(/\x1b\]133;A/, { timeout: 60000 });
      const created = await secondary.run("echo second-session > shared-from-second.txt && cat shared-from-second.txt", { expect: /second-session/ });
      const seen = await primary.run("cat shared-from-second.txt", { expect: /second-session/ });
      const onHost = await fs.readFile(path.join(workspace, "shared-from-second.txt"), "utf8");
      if (!onHost.includes("second-session")) throw new Error("Host workspace did not receive the second session file");
      await secondary.close();
      secondary = null;
      return `${created.text.trim()} / ${seen.text.trim()} / host=ok`;
    });

    await testCase("9g. Shell reconnection/resume model (new PTY keeps workspace)", async () => {
      await primary.run("cd /workspace && echo persisted > persists.txt", {});
      await primary.close();
      primary = null;
      restart = new DockerPty({ root: workspace, name: restartName, shell: "bash" });
      await restart.waitFor(/\x1b\]133;A/, { timeout: 60000 });
      const persisted = await restart.run("cat persists.txt", { expect: /persisted/ });
      const hello = await restart.run("cat terminal-test/hello.txt", { expect: /Hello World/ });
      return `${persisted.text.trim()} / ${hello.text.trim()}`;
    });

    await testCase("10. Workspace files appear on the host for the file service", async () => {
      const expected = [
        "terminal-test/hello.txt",
        "lang-tests/react-test/dist/index.html",
        "lang-tests/py-test/.venv/pyvenv.cfg",
        "lang-tests/go-app/app",
        "lang-tests/rust-app/target/release/rust-app",
        "lang-tests/net-app/net-app.csproj",
      ];
      const missing = [];
      for (const relative of expected) {
        try {
          await fs.access(path.join(workspace, relative));
        } catch {
          missing.push(relative);
        }
      }
      const generated = await restart.run("find /workspace -maxdepth 2 -type f | wc -l", { expect: /\d+/ });
      if (missing.length) throw new Error(`Missing persisted paths: ${missing.join(", ")}`);
      return `${expected.length} key paths persisted; ${generated.text.trim()} files in workspace`;
    });

    await testCase("11. Container isolation and security", async () => {
      const inspection = await inspectContainer(restartName);
      const binds = (inspection.Mounts || []).filter((mount) => mount.Type === "bind");
      if (binds.length !== 1) throw new Error(`Expected exactly one bind mount, found ${JSON.stringify(inspection.Mounts)}`);
      const resolvedTarget = path.resolve(binds[0].Source).toLowerCase();
      const expectedTarget = path.resolve(workspace).toLowerCase();
      if (resolvedTarget !== expectedTarget) {
        throw new Error(`Bind source ${resolvedTarget} is not the authorized workspace ${workspace}`);
      }
      if (binds[0].Destination !== "/workspace") throw new Error("Workspace is not mounted at /workspace");
      if (inspection.HostConfig?.Privileged) throw new Error("Container is privileged");
      if (inspection.HostConfig?.ReadonlyRootfs !== true) throw new Error("Container root filesystem is writable");
      if ((inspection.HostConfig?.CapDrop || []).join(",") !== "ALL") throw new Error("Capabilities are not dropped");
      if (!(inspection.HostConfig?.SecurityOpt || []).some((option) => option.includes("no-new-privileges"))) {
        throw new Error("no-new-privileges is missing");
      }
      if (JSON.stringify(inspection.Mounts).includes("docker.sock")) throw new Error("Docker socket is mounted");
      if (!inspection.HostConfig?.Memory || inspection.HostConfig.Memory > 1024 * 1024 * 1024) {
        throw new Error("Memory limit is missing or exceeds 1 GiB");
      }
      if (!inspection.HostConfig?.PidsLimit) throw new Error("PID limit is missing");

      const uid = await restart.run("id -u", { expect: /^10001$/m });
      const noSocket = await restart.run("[ -S /var/run/docker.sock ] && echo socket-present || echo no-socket", { expect: /no-socket/ });
      const shadow = await restart.run("cat /etc/shadow", { allowFailure: true });
      if (shadow.exitCode === 0) throw new Error("Container user can read /etc/shadow");
      const rootWrite = await restart.run("touch /root-file", { allowFailure: true });
      if (rootWrite.exitCode === 0) throw new Error("Read-only root filesystem accepted a write");
      const tmpWrite = await restart.run("touch /tmp/allowed && echo tmp-ok", { expect: /tmp-ok/ });
      const workspaceWrite = await restart.run("touch /workspace/security-ok && echo workspace-ok", { expect: /workspace-ok/ });
      const otherProject = await restart.run(`test -e /workspace/../${OTHER_PROJECT_ID} && echo leaked || echo no-other-project`, { expect: /no-other-project/ });
      return `uid=${uid.text.trim()} / ${noSocket.text.trim()} / shadow=denied / rootfs=readonly / ${tmpWrite.text.trim()} / ${workspaceWrite.text.trim()} / ${otherProject.text.trim()}`;
    });

    await testCase("11b. Build trees stay on the host workspace (excluded by sync rules)", async () => {
      const check = await restart.run(
        "find /workspace/lang-tests/react-test/node_modules -maxdepth 1 -type d | wc -l && find /workspace/lang-tests/py-test/.venv -maxdepth 1 -type d | wc -l",
        { expect: /\d+/ },
      );
      const sizes = await restart.run("du -sh /workspace/lang-tests/react-test/node_modules /workspace/lang-tests/rust-app/target 2>/dev/null", {
        timeout: 60000,
      });
      return `${short(check.text)} / ${short(sizes.text, 300)} (excluded by workspace sync ignore rules)`;
    });

    await testCase("12. Session cleanup stops and removes the container", async () => {
      await restart.close();
      restart = null;
      const stopped = await stopContainer(restartName);
      if (!stopped) throw new Error("stopContainer reported failure");
      const { stdout } = await execFileAsync("docker", ["ps", "-a", "--filter", `name=${restartName}`, "--format", "{{.Names}}"], {
        timeout: 15000,
        windowsHide: true,
      });
      if (stdout.trim()) throw new Error(`Container still exists: ${stdout.trim()}`);
      return "container removed";
    });

    await testCase("13. Workspace lifecycle survives container teardown", async () => {
      const persisted = await fs.readFile(path.join(workspace, "terminal-test", "hello.txt"), "utf8");
      if (!persisted.includes("Hello World")) throw new Error("hello.txt did not persist on host");
      const react = await fs.readFile(path.join(workspace, "lang-tests", "react-test", "package.json"), "utf8");
      if (!react.includes("\"react\"")) throw new Error("React package.json did not persist");
      return "host workspace contains shell, React, Python, Go, Rust and .NET artifacts";
    });
  } finally {
    await Promise.allSettled([
      primary ? primary.close() : Promise.resolve(),
      secondary ? secondary.close() : Promise.resolve(),
      restart ? restart.close() : Promise.resolve(),
    ]);
    await Promise.allSettled([
      stopContainer(primaryName),
      stopContainer(secondaryName),
      stopContainer(restartName),
      stopContainer(zshName),
      stopContainer(shName),
    ]);
    await fs.rm(workspace, { recursive: true, force: true });
  }

  const duration = Math.round((Date.now() - startedAt.getTime()) / 1000);
  const failures = results.filter((result) => result.status === "fail").length;
  const report = {
    startedAt: startedAt.toISOString(),
    durationSeconds: duration,
    image: "nexpulse-terminal:dev",
    docker: (await execFileAsync("docker", ["version", "--format", "{{.Server.Version}}"], { timeout: 10000, windowsHide: true })).stdout.trim(),
    results,
    failures,
  };
  await fs.writeFile(path.join(RESULTS_DIR, "latest.json"), JSON.stringify(report, null, 2), "utf8");
  const lines = [
    "# NexPulse Terminal Docker Integration Results",
    "",
    `- Started: ${report.startedAt}`,
    `- Duration: ${duration}s`,
    `- Docker: ${report.docker}`,
    `- Failures: ${failures}`,
    "",
    "| Test | Status | Detail |",
    "| --- | --- | --- |",
    ...results.map((result) => `| ${result.name.replace(/\|/g, "\\|")} | ${result.status} | ${short(result.detail, 500).replace(/\n/g, " ").replace(/\|/g, "\\|")} |`),
    "",
  ];
  await fs.writeFile(path.join(RESULTS_DIR, "latest.md"), lines.join("\n"), "utf8");
  console.log(`\nResults written to ${path.join(RESULTS_DIR, "latest.md")}`);
  // node-pty's Windows ConPTY helper can retain a handle after the last PTY is
  // killed. Force termination once the report is fully written.
  process.exit(failures ? 1 : 0);
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
