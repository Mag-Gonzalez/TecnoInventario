import { spawn } from "node:child_process";

const commands = [
  ["--prefix", "server", "start"],
  ["--prefix", "frontend", "run", "dev", "--", "--host", "127.0.0.1", "--strictPort"],
];

const children = commands.map(args => spawn("npm", args, {
  stdio: "inherit",
  detached: true,
  env: {...process.env, APP_ENV: "institutional"},
}));
let stopping = false;

function stop(status: number) {
  if (stopping) return;
  stopping = true;
  process.exitCode = status;
  for (const child of children) {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    }
  }
}

for (const child of children) {
  child.on("exit", code => stop(code ?? 1));
  child.on("error", error => {
    console.error(error.message);
    stop(1);
  });
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
