/** The four components of the ZENO protocol architecture. */
export const protocolComponents = [
  {
    name: "ZENO Engine",
    docs: "/docs/protocol/engine",
    description: "Evaluates BFV ciphertexts off-chain.",
    responsibilities: [
      "Add, subtract, and multiply encrypted integers",
      "Evaluate one operation per input pair",
      "Store encrypted results for the signed-in wallet",
    ],
  },
  {
    name: "ZENO Contracts",
    docs: "/docs/developers/contracts",
    description: "Solidity contracts for asset custody and message delivery.",
    responsibilities: [
      "Hold mock USDC in the canonical vault",
      "Record balance commitments",
      "Record local message delivery and result digests",
    ],
  },
  {
    name: "ZENO Gateway",
    docs: "/docs/protocol/gateway",
    description: "Coordinates requests between the two local EVM endpoints.",
    responsibilities: [
      "Check the source event before delivery",
      "Track the request on the destination chain",
      "Release routed results after digest registration",
    ],
  },
  {
    name: "ZENO SDK",
    docs: "/docs/developers/sdk",
    description: "Connects browser applications to the protocol APIs using the workspace wallet session.",
    responsibilities: [
      "Encrypt inputs on the client",
      "Prepare asset requests for wallet signing",
      "Submit and resume local Gateway requests",
    ],
  },
] as const;
