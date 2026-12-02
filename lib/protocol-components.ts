/** The four components of the proposed ZENO protocol architecture. */
export const protocolComponents = [
  {
    name: "ZENO Engine",
    description: "The runtime for Fully Homomorphic Encryption (FHE).",
    responsibilities: [
      "Add, subtract, and multiply encrypted integers",
      "Compute updates to confidential state",
      "Generate encrypted computation results",
    ],
  },
  {
    name: "ZENO Contracts",
    description: "Libraries for Confidential Smart Contracts.",
    responsibilities: [
      "Reference encrypted state from contracts",
      "Expose cross-chain message endpoints",
      "Define programmable access policies",
    ],
  },
  {
    name: "ZENO Gateway",
    description: "The coordination layer for chains and computation.",
    responsibilities: [
      "Route messages and coordinate authentication and verification",
      "Manage encrypted computation requests",
      "Coordinate authorized result retrieval",
    ],
  },
  {
    name: "ZENO SDK",
    description: "Client APIs and libraries for application developers.",
    responsibilities: [
      "Encrypt inputs on the client",
      "Interact with confidential contracts",
      "Send encrypted cross-chain messages",
    ],
  },
] as const;
