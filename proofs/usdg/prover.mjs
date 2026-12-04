import { fork } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

// A separate Node process avoids web-worker's global hooks in native worker
// threads. Use a private IPC channel for the witness and discard library output.
export function proveLeg(artifactDir, witness) {
  return new Promise((accept, reject) => {
    const input = { artifactDir: resolve(artifactDir), witness };
    const child = fork(new URL(import.meta.url), ["--prove-leg"], {
      execArgv: [], serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    let result;
    child.once("message", (message) => { result = message; });
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0 && result) accept(result);
      else reject();
    });
    try {
      child.send(input, (error) => {
        if (error) { child.kill(); reject(); }
      });
    } catch {
      child.kill();
      reject();
    }
  }).catch(() => {
    // Construction, serialization and witness-calculator errors can include inputs.
    throw new Error("Could not generate and verify the USDG transition proof.");
  });
}

if (import.meta.main && process.argv[2] === "--prove-leg" && process.send) {
  process.once("message", async ({ artifactDir, witness }) => {
    try {
      const { groth16 } = await import("snarkjs");
      const { initializeCurve } = await import("./runtime.mjs");
      await initializeCurve();
      const verifyingKey = JSON.parse(await readFile(join(artifactDir, "vkey.json"), "utf8"));
      if (verifyingKey.nPublic !== 15) throw new Error("Expected 15 public signals");
      const { proof, publicSignals } = await groth16.fullProve(
        witness, join(artifactDir, "transition.wasm"), join(artifactDir, "final.zkey"),
      );
      if (!await groth16.verify(verifyingKey, publicSignals, proof)) throw new Error("Invalid proof");
      await new Promise((accept, reject) => {
        process.send({ proof, publicSignals }, (error) => error ? reject(error) : accept());
      });
    } catch {
      process.exitCode = 1;
    } finally {
      process.disconnect();
    }
  });
}
