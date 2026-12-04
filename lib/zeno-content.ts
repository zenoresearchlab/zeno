export const backends = {
  fhe: {
    name: "FHE",
    fullName: "Fully Homomorphic Encryption",
    title: "Encrypted Computation",
    description: "Perform supported operations on encrypted information without accessing its original plaintext.",
    example: "Calculate a total while keeping individual values confidential.",
    assumption: "The scheme must support the requested operation. A separate verification mechanism or a trusted executor must establish that the engine evaluated the intended computation.",
    output: "Encrypted computation result",
  },
  zkp: {
    name: "ZKP",
    fullName: "Zero-Knowledge Proofs",
    title: "Private verification",
    description: "Prove that a statement or condition is valid without revealing the underlying private information.",
    example: "Verify that a value meets a threshold without revealing the value.",
    assumption: "A verifier needs a precise statement and a sound proof system. The statement and public inputs remain visible. Setup assumptions depend on the proof system.",
    output: "Proof of a defined statement",
  },
  mpc: {
    name: "MPC",
    fullName: "Multi-Party Computation",
    title: "Collaborative computation",
    description: "Allow multiple participants to jointly compute results without unnecessarily exposing their individual inputs.",
    example: "Compute a shared average across participants with separate inputs.",
    assumption: "In threshold decryption, enough key holders must participate to release a result. A group that reaches the threshold could act together outside the application's policy.",
    output: "Agreed collaborative result",
  },
} as const;

export type Backend = keyof typeof backends;

export const sdkExample = `import { connectProtocolClient } from "@zenoresearchlab/sdk";

const client = await connectProtocolClient();
const payload = await client.encrypt(17, 25, "add");
const execution = await client.execute(payload.payloadId);
const sum = await client.decrypt(execution);`;
