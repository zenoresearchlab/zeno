import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function solidityCompiler() {
  const cacheRoots = [
    process.env.SVM_HOME,
    join(homedir(), ".svm"),
    join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "svm"),
    join(homedir(), "Library", "Application Support", "svm"),
  ];
  const installed = cacheRoots.filter(Boolean).map(root => join(root, "0.8.28", "solc-0.8.28")).find(existsSync);
  const compiler = process.env.SOLC || installed || "solc";
  const version = execFileSync(compiler, ["--version"], { encoding: "utf8" });
  if (!version.includes("0.8.28+commit.7893614a")) throw new Error("Use solc 0.8.28.");
  return compiler;
}
