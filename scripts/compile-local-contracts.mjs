import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
const cacheRoots = [process.env.SVM_HOME, join(homedir(), ".svm"),
  join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "svm"),
  join(homedir(), "Library", "Application Support", "svm")];
const installed = cacheRoots.filter(Boolean).map(root => join(root, "0.8.28", "solc-0.8.28")).find(existsSync);
const compiler = process.env.SOLC || installed || "solc";
const version = execFileSync(compiler, ["--version"], { encoding: "utf8" });
if (!version.includes("0.8.28+commit.7893614a")) throw new Error("Use solc 0.8.28.");
const file = "contracts/LocalRelay.sol";
function compile(sourceFile) {
  const raw = JSON.parse(
    execFileSync(
      compiler,
      ["--optimize", "--evm-version", "paris", "--combined-json", "abi,bin,bin-runtime", sourceFile],
      { encoding: "utf8" },
    ),
  );
  const result = {};
  for (const [key, body] of Object.entries(raw.contracts)) {
    const name = key.split(":").pop();
    if (name !== "MessageDomain")
      result[name] = { abi: body.abi, bytecode: "0x" + body.bin, runtime: "0x" + body["bin-runtime"] };
  }
  return JSON.stringify(result, null, 2) + "\n";
}
writeFileSync("lib/contracts/local-artifacts.json", compile(file));
writeFileSync("lib/contracts/asset-artifacts.json", compile("contracts/LocalConfidentialAsset.sol"));
writeFileSync("lib/contracts/robinhood-asset-artifacts.json", compile("contracts/RobinhoodConfidentialAsset.sol"));
const sources = {
  relay: readFileSync(file, "utf8"),
  planned: readFileSync("contracts/PlannedExamples.sol", "utf8"),
};
writeFileSync("lib/contracts/source.json", JSON.stringify(sources, null, 2) + "\n");
