export const capabilities = [
  {
    icon: "network",
    title: "Confidential Messaging",
    text: "The local Gateway relays a commitment from one chain to another. The encrypted inputs stay off-chain. The route and participants are public.",
  },
  {
    icon: "engine",
    title: "Encrypted Computation",
    text: "The Engine adds, subtracts, or multiplies two encrypted integers. The browser tab that encrypted them holds the key to the result.",
  },
  {
    icon: "keys",
    title: "Programmable Disclosure",
    text: "A sender can give another wallet time-limited access to the amount of one settled transfer. Revoking access stops future reads through the asset key service.",
  },
];

export const stages = [
  { title: "Encrypt", text: "Your browser encrypts two integers. Your wallet signs a request that records their commitment on the source chain." },
  { title: "Relay", text: "The relay checks the confirmed source event. The operator delivers the request to the receiver on the local destination chain." },
  { title: "Compute", text: "The Engine evaluates the ciphertexts off-chain. The operator registers a digest of the encrypted result on the receiver." },
  { title: "Decrypt", text: "Your signed-in wallet retrieves the encrypted result. The tab that created the inputs uses its key to decrypt it." },
];

export const foundations = [
  { title: "Fully Homomorphic Encryption", action: "Compute", role: "The Engine uses Microsoft SEAL’s BFV scheme to add, subtract, or multiply two encrypted unsigned 8-bit inputs.", status: "Experimental BFV runtime", href: "/docs/cryptography#fully-homomorphic-encryption" },
  { title: "Zero-Knowledge Proofs", action: "Verify", role: "The USDG vault candidate checks Groth16 proofs that the sender’s debit matches the recipient’s credit without publishing the transfer amount.", status: "Tested on a local EVM", href: "/docs/deployments#native-usdg" },
  { title: "Multi-Party Computation", action: "Coordinate", role: "ZENO is researching threshold decryption, where several independent key holders would need to cooperate to open an asset value.", status: "Key custody in research", href: "/docs/research#distributed-keys" },
  { title: "Cross-chain Messaging", action: "Connect", role: "The local receiver checks the relay operator and the message ID before accepting delivery. It rejects duplicate messages.", status: "Local EVM route", href: "/docs/protocol/gateway#lifecycle" },
];

export const applications = [
  { title: "ZENO Assets", text: "Shield mock USDC, send part of the balance to another wallet, and use Unshield to redeem it on a verified Robinhood installation." },
  { title: "USDG vault candidate", text: "In local tests, two wallets can deposit a test token, transfer a confidential amount, and redeem their balances. The recipient approves the transfer before it settles." },
  { title: "Auction demo", text: "The Markets workspace lets you follow an auction with example bids in your browser." },
  { title: "Proposed confidential swaps", text: "A swap would exchange two assets in one settlement. It requires a second backed asset and a way to enforce the agreed price." },
];
