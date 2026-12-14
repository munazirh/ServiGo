import { spawn } from "node:child_process";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const commands = [
  ["backend", ["run", "start", "--workspace=backend"]],
  ["frontend", ["run", "dev", "--workspace=frontend"]],
];

const children = commands.map(([name, args]) => {
  const child = spawn(npm, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, SERVIGO_DEV_PROCESS: name },
  });
  child.on("exit", (code) => {
    if (code && code !== 0) shutdown(code);
  });
  return child;
});

let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
  process.exitCode = code;
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
