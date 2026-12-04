import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { readBinFile } from "@iden3/binfileutils";
import { powersOfTau, r1cs, zKey } from "snarkjs";
import { initializeCurve } from "./runtime.mjs";

const packageDir = fileURLToPath(new URL(".", import.meta.url));
const snarkjsEntry = import.meta.resolve("snarkjs");
const artifactNames = [
  "transition.r1cs", "transition.wasm", "phase1.ptau", "final.zkey",
  "vkey.json", "GeneratedGroth16Verifier.sol",
];

async function copyTranscript(source, destination) {
  if (!(await stat(source)).isFile()) throw new Error("Expected a regular ceremony file");
  await pipeline(createReadStream(source), createWriteStream(destination, { flags: "wx", mode: 0o600 }));
}

async function readTranscript(file, type, maxVersion, read) {
  const { fd, sections } = await readBinFile(file, type, maxVersion);
  try {
    if (fd.pos !== fd.totalSize) throw new Error(`Invalid ${type} transcript length`);
    return await read(fd, sections);
  } finally {
    await fd.close();
  }
}

function countContributions(records, phase) {
  if (!records.some((record) => record.type === 0)) {
    throw new Error(`Expected at least one non-beacon ${phase} contribution`);
  }
  return records.length;
}

async function inspectCeremony(ptau, finalKey, curve, minimumPower) {
  // The public snarkjs verifier can validate an uncontributed initial zkey.
  // Its pinned readers expose the same typed MPC records used by its verifier.
  const tauReader = await import(new URL("./src/powersoftau_utils.js", snarkjsEntry));
  const keyReader = await import(new URL("./src/zkey_utils.js", snarkjsEntry));
  const phase1 = await readTranscript(ptau, "ptau", 1, async (fd, sections) => {
    const header = await tauReader.readPTauHeader(fd, sections);
    if (header.curve.r !== curve.r || header.power < minimumPower) {
      throw new Error("Powers of Tau curve or capacity does not match the USDG circuit");
    }
    if ([12, 13, 14, 15].some((section) => sections[section]?.length !== 1)) {
      throw new Error("Expected a Powers of Tau transcript prepared for phase two");
    }
    const records = await tauReader.readContributions(fd, curve, sections);
    return { power: header.power, phase1Contributions: countContributions(records, "phase one") };
  });
  const phase2Contributions = await readTranscript(finalKey, "zkey", 2, async (fd, sections) => {
    const header = await keyReader.readHeader(fd, sections);
    if (header.protocol !== "groth16" || header.q !== curve.q || header.r !== curve.r) {
      throw new Error("Expected a BN254 Groth16 zkey");
    }
    const { contributions } = await keyReader.readMPCParams(fd, curve, sections);
    return countContributions(contributions, "phase two");
  });
  return { ...phase1, phase2Contributions };
}

async function setup(output, supplied) {
  // Reserve the destination atomically, including when two invocations race.
  process.umask(0o077);
  await mkdir(output, { mode: 0o700 });
  const scratch = await mkdtemp(join(output, ".setup-"));
  const started = Date.now();
  try {
    console.log("Compiling the USDG transition circuit (Circom 2.2.3, O2).");
    execFileSync(process.execPath, [
      join(packageDir, "node_modules/circom2/cli.js"), "circuits/transition.circom",
      "--r1cs", "--wasm", "--O2", "-l", "node_modules", "-o", scratch,
    ], { cwd: packageDir, stdio: "inherit" });

    const circuit = join(scratch, "transition.r1cs");
    await rename(join(scratch, "transition_js/transition.wasm"), join(scratch, "transition.wasm"));
    const curve = await initializeCurve();
    const { nConstraints, nPubInputs, nOutputs } = await r1cs.info(circuit);
    const publicSignals = nPubInputs + nOutputs;
    if (publicSignals !== 15) throw new Error("Expected 15 public signals for the USDG adapter");
    const minimumPower = Math.ceil(Math.log2(nConstraints + publicSignals + 1));
    const ptau = join(scratch, "phase1.ptau");
    const finalKey = join(scratch, "final.zkey");
    let parameters = { power: minimumPower };
    if (supplied) {
      console.log("Checking supplied ceremony transcripts against the rebuilt USDG circuit.");
      await copyTranscript(supplied.ptau, ptau);
      await copyTranscript(supplied.zkey, finalKey);
      parameters = await inspectCeremony(ptau, finalKey, curve, minimumPower);
    } else {
      console.log(`Generating local development parameters for ${nConstraints} constraints at power ${minimumPower}.`);
      const initialTau = join(scratch, "initial.ptau");
      const contributedTau = join(scratch, "contributed.ptau");
      await powersOfTau.newAccumulator(curve, minimumPower, initialTau);
      await powersOfTau.contribute(initialTau, contributedTau, "local phase one", randomBytes(64).toString("hex"));
      await powersOfTau.preparePhase2(contributedTau, ptau);
    }
    if (await powersOfTau.verify(ptau) !== true) throw new Error("Invalid Powers of Tau transcript");

    if (!supplied) {
      console.log("Contributing to the circuit-specific key.");
      const initialKey = join(scratch, "initial.zkey");
      if (await zKey.newZKey(circuit, ptau, initialKey) === -1) throw new Error("Groth16 key setup failed");
      await zKey.contribute(initialKey, finalKey, "local phase two", randomBytes(64).toString("hex"));
    }
    console.log("Verifying the final proving key against the locally compiled R1CS.");
    if (await zKey.verifyFromR1cs(circuit, ptau, finalKey) !== true) throw new Error("Invalid circuit-specific zkey");

    const verifyingKey = await zKey.exportVerificationKey(finalKey);
    if (verifyingKey.nPublic !== publicSignals) throw new Error("Verifier public signal count mismatch");
    if (JSON.stringify(verifyingKey.vk_delta_2) === JSON.stringify(verifyingKey.vk_gamma_2)) {
      throw new Error("The final Groth16 key still has its initial delta");
    }
    await writeFile(join(scratch, "vkey.json"), JSON.stringify(verifyingKey, null, 2) + "\n", { flag: "wx" });
    const template = new URL("./templates/verifier_groth16.sol.ejs", snarkjsEntry);
    const solidity = await zKey.exportSolidityVerifier(finalKey, { groth16: await readFile(template, "utf8") });
    await writeFile(join(scratch, "GeneratedGroth16Verifier.sol"), solidity, { flag: "wx" });

    const sha256 = {};
    for (const name of artifactNames) {
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(join(scratch, name))) hash.update(chunk);
      sha256[name] = hash.digest("hex");
    }
    const profile = supplied ? "supplied-ceremony" : "development-only";
    const manifest = { profile, constraints: nConstraints, publicSignals, ...parameters, sha256 };
    await writeFile(join(scratch, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
    for (const name of [...artifactNames, "manifest.json"]) await rename(join(scratch, name), join(output, name));
    console.log(`Verified ${profile} artifacts in ${output} (${((Date.now() - started) / 1000).toFixed(1)}s).`);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

const [output, flag, ptau, zkey] = process.argv.slice(2);
if (process.argv.length === 3 && output && !output.startsWith("--")) {
  await setup(resolve(output));
} else if (process.argv.length === 6 && output && !output.startsWith("--")
    && flag === "--verify-ceremony" && ptau && zkey) {
  await setup(resolve(output), { ptau: resolve(ptau), zkey: resolve(zkey) });
} else {
  console.error("Usage: node setup.mjs <new-output-directory> [--verify-ceremony <prepared.ptau> <final.zkey>]");
  process.exitCode = 2;
}
