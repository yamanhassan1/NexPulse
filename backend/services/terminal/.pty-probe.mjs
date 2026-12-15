import { spawn } from "node-pty";

const mode = process.argv[2] || "conpty";
const options = {
  name: "xterm-256color",
  cols: 100,
  rows: 30,
  cwd: process.cwd(),
  env: process.env,
};
if (mode === "winpty") options.useConpty = false;
if (mode === "conpty-strict") options.conptyInheritCursor = true;

const pty = spawn("docker", ["run", "--rm", "-it", "--entrypoint", "bash", "nexpulse-terminal:dev", "--noprofile", "--norc", "-c", "echo NEXPULSE_PTY_OK; sleep 1"], options);
pty.onData((data) => {
  process.stdout.write(data);
});
pty.onExit(({ exitCode }) => {
  console.log(`\nEXIT=${exitCode}`);
});
