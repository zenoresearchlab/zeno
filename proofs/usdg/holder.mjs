import { text } from "node:stream/consumers";
import { statementHash } from "./encoding.mjs";
import { makeWitness } from "./openings.mjs";
import { proveLeg } from "./prover.mjs";

/** Each holder supplies only their own old and new balance openings. */
export async function proveHolderTransition(artifactDir, input) {
  const statement = statementHash(input.domain, input.transition);
  if (input.statement !== undefined && input.statement.toLowerCase() !== statement) {
    throw new Error("The supplied vault statement differs from the transition.");
  }
  const witness = makeWitness({ ...input, statement });
  return proveLeg(artifactDir, witness);
}

if (import.meta.main) {
  if (process.argv.length !== 3 || process.stdin.isTTY) {
    console.error("Usage: node proofs/usdg/holder.mjs ARTIFACT_DIRECTORY < private-input.json");
    process.exitCode = 1;
  } else {
    try {
      const input = JSON.parse(await text(process.stdin));
      const result = await proveHolderTransition(process.argv[2], input);
      console.log(JSON.stringify(result));
    } catch {
      // Parser and witness-calculator errors may include private input.
      console.error("Could not prove this transition. Check the artifact set, transition and private openings.");
      process.exitCode = 1;
    }
  }
}
