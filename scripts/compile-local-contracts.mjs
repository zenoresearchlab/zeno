import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { solidityCompiler } from "./solidity-compiler.mjs";

const compiler = solidityCompiler();
const file = "contracts/LocalRelay.sol";
function compile(sourceFile, onlyContract) {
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
    if (name !== "MessageDomain" && (!onlyContract || name === onlyContract))
      result[name] = { abi: body.abi, bytecode: "0x" + body.bin, runtime: "0x" + body["bin-runtime"] };
  }
  if (onlyContract && !result[onlyContract]) throw new Error("Missing compiler output for " + onlyContract);
  return JSON.stringify(result, null, 2) + "\n";
}
writeFileSync("lib/contracts/local-artifacts.json", compile(file));
writeFileSync("lib/contracts/asset-artifacts.json", compile("contracts/LocalConfidentialAsset.sol"));
writeFileSync("lib/contracts/robinhood-asset-artifacts.json", compile("contracts/RobinhoodConfidentialAsset.sol"));
writeFileSync(
  "lib/contracts/robinhood-usdg-vault.json",
  compile("contracts/RobinhoodUsdGVerificationVault.sol", "RobinhoodUsdGVerificationVault"),
);
const sources = {
  relay: readFileSync(file, "utf8"),
  planned: readFileSync("contracts/PlannedExamples.sol", "utf8"),
};
writeFileSync("lib/contracts/source.json", JSON.stringify(sources, null, 2) + "\n");
