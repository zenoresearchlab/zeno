// Browsers keep fragments out of HTTP requests, so these published bookmarks resolve on the introduction.
export const topicBookmarks = [
  ["architecture", "Protocol architecture", "/docs/protocol/architecture"],
  ["zeno-gateway", "Gateway", "/docs/protocol/gateway"],
  ["zeno-engine", "Engine", "/docs/protocol/engine"],
  ["zeno-contracts", "Contracts", "/docs/developers/contracts"],
  ["zeno-sdk", "SDK workflows", "/docs/developers/sdk"],
  ["cross-chain-messaging", "Cross-chain messaging", "/docs/protocol/gateway#lifecycle"],
  ["cryptography", "Cryptographic foundations", "/docs/cryptography"],
  ["backend-fhe", "Fully homomorphic encryption", "/docs/cryptography#fully-homomorphic-encryption"],
  ["backend-zkp", "Execution verification", "/docs/security#execution-verification"],
  ["backend-mpc", "Distributed key management", "/docs/research#distributed-keys"],
  ["trust-assumptions", "Trust assumptions", "/docs/security#actors"],
  ["privacy-policies", "Disclosure policies", "/docs/assets#disclosure"],
  ["proposed-sdk", "SDK reference", "/docs/developers/api-reference"],
  ["playground-guide", "First calculation", "/docs/developers/quickstart#addition"],
  ["product-status", "Implementation status", "/docs/status"],
] as const;
