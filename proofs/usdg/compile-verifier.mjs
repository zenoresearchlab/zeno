import { execFileSync } from "node:child_process";
import { linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { keccak256 } from "viem";
import { solidityCompiler } from "../../scripts/solidity-compiler.mjs";

const adapter = "RobinhoodUsdGTransitionVerifier";
const adapterSource = adapter + ".sol";
const generatedSource = "GeneratedGroth16Verifier.sol";

/** Compile the adapter against DIR's exported circuit key, using stable metadata source names. */
export function compileVerifier(dir) {
  return compileVerifierSource(readFileSync(join(dir, generatedSource), "utf8"));
}

export function compileVerifierSource(source) {
  const input = {
    language: "Solidity",
    sources: {
      [adapterSource]: { content: readFileSync(new URL(adapterSource, import.meta.url), "utf8") },
      [generatedSource]: { content: source },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "paris",
      outputSelection: { [adapterSource]: { [adapter]: ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] } },
    },
  };
  const output = JSON.parse(execFileSync(solidityCompiler(), ["--standard-json"], {
    encoding: "utf8", input: JSON.stringify(input), maxBuffer: 16 * 1024 * 1024,
  }));
  const errors = (output.errors || []).filter(error => error.severity === "error");
  if (errors.length) throw new Error(errors.map(error => error.formattedMessage).join("\n"));
  const contract = output.contracts?.[adapterSource]?.[adapter];
  if (!contract?.evm?.bytecode?.object || !contract.evm.deployedBytecode?.object) {
    throw new Error("Missing verifier bytecode in Solidity compiler output.");
  }
  const runtime = "0x" + contract.evm.deployedBytecode.object;
  return { abi: contract.abi, bytecode: "0x" + contract.evm.bytecode.object, runtime, runtimeCodeHash: keccak256(runtime) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw new Error("Usage: node proofs/usdg/compile-verifier.mjs DIR");
  const dir = resolve(process.argv[2]);
  const artifact = compileVerifier(dir);
  const temporary = mkdtempSync(join(dir, ".verifier-"));
  try {
    const file = join(temporary, "verifier.json");
    writeFileSync(file, JSON.stringify(artifact, null, 2) + "\n", { flag: "wx" });
    // Publish a complete file atomically. link fails if an earlier build already exists.
    linkSync(file, join(dir, "verifier.json"));
    console.log("Verifier runtime code hash:", artifact.runtimeCodeHash);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}
