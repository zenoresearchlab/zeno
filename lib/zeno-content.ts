export const backends = {
  fhe: {
    name: "FHE",
    fullName: "Fully Homomorphic Encryption",
    title: "Confidential computation",
    description: "Perform supported operations on encrypted information without accessing its original plaintext.",
    example: "Calculate a total while keeping individual values confidential.",
    assumption: "Requires a suitable encryption scheme, supported operations, and a defined decryption authority. Encryption alone does not prove execution was correct.",
    output: "Encrypted computation result",
  },
  zkp: {
    name: "ZKP",
    fullName: "Zero-Knowledge Proofs",
    title: "Private verification",
    description: "Prove that a statement or condition is valid without revealing the underlying private information.",
    example: "Verify that a value meets a threshold without revealing the value.",
    assumption: "Requires a precisely defined statement and proof system. Public inputs and the statement's outcome are still disclosed; setup assumptions depend on the system.",
    output: "Proof of a defined statement",
  },
  mpc: {
    name: "MPC",
    fullName: "Multi-Party Computation",
    title: "Collaborative computation",
    description: "Allow multiple participants to jointly compute results without unnecessarily exposing their individual inputs.",
    example: "Compute a shared average across participants with separate inputs.",
    assumption: "Requires a participant model, a protocol, and an explicit collusion threshold. The output can still reveal information about the inputs.",
    output: "Agreed collaborative result",
  },
} as const;

export type Backend = keyof typeof backends;

export const products = [
  { name: "ZENO Compute", category: "Confidential computing infrastructure", text: "Designed to enable supported computations on encrypted data while keeping sensitive inputs confidential.", status: "Planned", backend: "fhe" },
  { name: "ZENO Engine", category: "Adaptive privacy orchestration", text: "A programmable execution layer designed to coordinate cryptographic backends, privacy policies, and application requirements.", status: "Planned", backend: "all" },
  { name: "ZENO Proof", category: "Private verification infrastructure", text: "Designed to simplify proof generation and verification without unnecessary disclosure of sensitive information.", status: "Planned", backend: "zkp" },
  { name: "ZENO Intelligence", category: "Confidential AI infrastructure", text: "Exploring encrypted inference, private analytics, and confidential workflows for AI applications and autonomous agents.", status: "Research direction", backend: "all" },
  { name: "ZENO SDK", category: "Developer infrastructure", text: "A proposed integration interface for bringing cryptographic capabilities into applications through APIs and developer tools.", status: "Proposed API", backend: "all" },
] as const;

export const useCases = [
  { name: "Confidential finance", text: "Private financial calculations, encrypted balances, and confidential asset management.", symbol: "finance" },
  { name: "Artificial intelligence", text: "Encrypted inference and privacy-preserving analytics for supported machine learning models.", symbol: "intelligence" },
  { name: "Autonomous agents", text: "Confidential workflows involving sensitive information, private inputs, and protected decision-making.", symbol: "agents" },
  { name: "Web3 applications", text: "Privacy-preserving smart contract interactions and confidential application workflows.", symbol: "web3" },
  { name: "Enterprise infrastructure", text: "Collaborative analytics and sensitive business processes with controlled information disclosure.", symbol: "enterprise" },
  { name: "Digital identity", text: "Verification of supported credentials and eligibility requirements with less exposure of personal information.", symbol: "identity" },
] as const;

export const sdkExample = `import { Zeno } from "@zeno/sdk";

const zeno = new Zeno();

const workflow = await zeno.compute({
  operation: "encrypted_sum",
  inputs: encryptedInputs,
  policy: {
    confidentiality: "strict",
    disclosure: "authorized_only"
  }
});

const result = await workflow.execute();`;
