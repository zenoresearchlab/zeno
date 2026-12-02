import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const compiler = process.env.SOLC || "solc";
const version = execFileSync(compiler, ["--version"], { encoding: "utf8" });
if (!version.includes("0.8.28+commit.7893614a")) throw new Error("Use solc 0.8.28.");
const file = "contracts/LocalRelay.sol";
const raw = JSON.parse(
  execFileSync(
    compiler,
    ["--optimize", "--evm-version", "paris", "--combined-json", "abi,bin,bin-runtime", file],
    { encoding: "utf8" },
  ),
);
const result = {};
for (const [key, body] of Object.entries(raw.contracts)) {
  const name = key.split(":").pop();
  if (name !== "MessageDomain")
    result[name] = { abi: body.abi, bytecode: "0x" + body.bin, runtime: "0x" + body["bin-runtime"] };
}
writeFileSync("lib/contracts/local-artifacts.json", JSON.stringify(result, null, 2) + "\n");
const sources = {
  relay: readFileSync(file, "utf8"),
  planned: readFileSync("contracts/PlannedExamples.sol", "utf8"),
};
writeFileSync("lib/contracts/source.json", JSON.stringify(sources, null, 2) + "\n");
