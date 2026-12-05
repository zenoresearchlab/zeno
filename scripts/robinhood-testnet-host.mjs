import { spawn } from "node:child_process";
import { createRequire } from "node:module";

// The relay runs outside Next.js. Load the same production configuration for
// both processes before applying the wallet-operated testnet profile.
process.env.NODE_ENV = "production";
const nextRequire = createRequire(import.meta.resolve("next/package.json"));
nextRequire("@next/env").loadEnvConfig(process.cwd());
await import("./robinhood-testnet.mjs");

if (process.env.ZENO_DB_PATH === ":memory:") {
  throw new Error("The testnet host and relay must share a database on disk.");
}

const children = new Set();
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill("SIGTERM");
  // A stuck RPC or HTTP request must not leave the other service orphaned.
  setTimeout(() => {
    for (const child of children) child.kill("SIGKILL");
  }, 10_000).unref();
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

for (const [name, args] of [
  ["Web server", ["node_modules/next/dist/bin/next", "start"]],
  ["Asset relay", ["--import", "tsx", "scripts/assets-relay.ts"]],
]) {
  const child = spawn(process.execPath, args, { stdio: "inherit" });
  children.add(child);
  child.on("error", (error) => {
    console.error(`${name} process failed: ${error.message}`);
    stop(1);
  });
  child.once("close", (code, signal) => {
    children.delete(child);
    if (!stopping) {
      console.error(`${name} stopped (${signal || code}). Stopping the testnet host.`);
      stop(code || 1);
    }
  });
}
