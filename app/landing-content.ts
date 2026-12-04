export const capabilities = [
  {
    icon: "network",
    title: "Confidential Messaging",
    text: "Carry ciphertext or an encrypted state reference between contracts. The destination needs to verify which chain and application sent the message.",
  },
  {
    icon: "engine",
    title: "Encrypted Computation",
    text: "Add, subtract, or multiply two encrypted integers. The evaluator receives ciphertexts and returns an encrypted result.",
  },
  {
    icon: "keys",
    title: "Programmable Disclosure",
    text: "Bind a request to its signing wallet. On the local route, the recipient can retrieve the encrypted output after destination registration.",
  },
];

export const stages = [
  { title: "Encrypt", text: "The client encrypts a value before submitting it to the source application. The message carries ciphertext or a reference to it." },
  { title: "Connect", text: "The Gateway routes the request. Acceptance depends on verifying its origin, intended destination, and freshness." },
  { title: "Compute", text: "The Engine evaluates a supported operation on encrypted inputs. The destination contract receives a reference to the encrypted result." },
  { title: "Authorize", text: "The recipient authenticates to retrieve the registered output. Their browser decrypts it using the key that encrypted the inputs." },
];

export const foundations = [
  { title: "Fully Homomorphic Encryption", action: "Compute", role: "The Engine uses Microsoft SEAL’s BFV scheme to add, subtract, or multiply two encrypted unsigned 8-bit inputs.", status: "Experimental BFV runtime", href: "/docs/cryptography#fully-homomorphic-encryption" },
  { title: "Zero-Knowledge Proofs", action: "Verify", role: "A proof could establish a defined claim, such as a value being in range, without publishing the underlying value.", status: "Proof integration planned", href: "/docs/security#execution-verification" },
  { title: "Multi-Party Computation", action: "Coordinate", role: "A threshold of independent key holders could cooperate on authorized decryption. The design depends on how many holders can collude or go offline.", status: "Key custody in research", href: "/docs/research#distributed-keys" },
  { title: "Cross-chain Messaging", action: "Connect", role: "A destination needs evidence of the source chain, sender, and message identity before it can accept an encrypted request.", status: "Local EVM route", href: "/docs/protocol/gateway#lifecycle" },
];

export const applications = [
  { title: "ZENO Assets", text: "Shield mock USDC, send a confidential amount, and redeem the underlying test token on a verified Robinhood deployment. The paired development chains also support bridging." },
  { title: "Confidential Finance", text: "A lending application could check whether collateral on one chain meets a borrowing limit on another, revealing only the eligibility decision." },
  { title: "Confidential Markets", text: "An auction could collect encrypted bids from several networks, then release the clearing price while individual bids remain sealed." },
  { title: "Confidential RWA", text: "A fund issuing tokenized real-world assets could give its auditor access to ownership records across networks while investors see only their own positions." },
];
