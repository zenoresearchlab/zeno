# Asset keys, evaluation and disclosure

ZENO Assets uses a shared BFV key for the accounts in a mock-token installation. The two local endpoints share one key context. The single-chain Robinhood Testnet trial uses its own context. The asset key service can read amounts during admission, balance refresh and disclosure. Wallets sign settlement transactions with separate keys, and the standalone Engine creates a separate key in each browser tab.

## Amount admission

The browser obtains an RSA public key and context identifier from the authenticated asset API. Web Crypto seals integer base units using RSA-OAEP-3072 and SHA-256. The OAEP label binds the ciphertext to the key identifier and request digest. The digest commits to deployment, chain, action, owner, recipient and wallet nonce. An envelope for one intent fails admission under a different intent. The admission service validates positive, canonical integer units up to 10,000.000000 mock USDC, then freshly encrypts the value in the shared SEAL BFV context. Public deposits and redemptions use the same canonical BFV amount encoding from their public units.

This ingress design prevents untrusted parties from supplying malleable BFV inputs to a decryption service. Clients receive the admission public key. The evaluator works with authenticated BFV records. Each record includes its key identifier, type, scope and a ciphertext authenticated with HMAC-SHA-256. The ledger stores the Keccak digest of that record onchain. No public token, wallet key or tab encryption key grants access to the asset master secret.

## Encrypted accounting

The asset profile uses Microsoft SEAL's default 128-bit-security BFV coefficient parameters for degree 4096, a separate 38-bit batching plaintext modulus and six-decimal integer units. The operational limit is ten billion base units. The modulus leaves room for both operands, signed differences and range-check sentinels. The branded asset representation is local to ZENO. [Microsoft SEAL](https://github.com/microsoft/SEAL)

Each ciphertext contains the integer in its first batch slot, followed by two groups of 34 prefix slots. For two unsigned integers, the most significant differing bit identifies which integer is larger. Equal high prefixes at a position containing a one on the greater side and a zero on the smaller side identify that position. Each unmatched bit receives a distinct out-of-range padding value for its side. The evaluator applies one BFV addition or subtraction to all slots. This yields an encrypted integer result and encrypted differences between corresponding prefixes. For debit the prefix test detects an amount above the balance. For credit it detects a balance above the remaining headroom. The encoding uses the prefix-set comparison identity described by Lin and Tzeng. [Original paper](https://doi.org/10.1007/11496137_31)

Before release, the policy process authenticates both input records and independently verifies that the candidate matches the expected deterministic SEAL operation. It decrypts the verified output, tests the appropriate lanes for zero and refreshes the encrypted representation for the next operation. It can observe the scalar and comparison slots during this step. The key-free evaluator and public chain receive no comparison lanes in plaintext. This is a trusted interactive check. A bridge relays an authenticated operand under the same key. The destination performs a fresh credit and applies its own account commitment check.

## Authorized disclosure

The web server selects the current account reference from the verified endpoint. The key policy validates the HTTP-only SIWE token against the session store and checks the account, selected chain and authenticated balance scope before returning the amount.

A transfer disclosure checks the stored operation ID, owner, network, amount commitment and request binding. The original sender can review their saved draft. After confirmed settlement the recipient can open the transfer. A third party needs a current grant for that operation and the purpose `transfer amount`. Revocation and expiry stop future requests. Recipients can retain information they already retrieved. Wallet addresses, route, timing and operation status are observable; public shield and unshield transactions disclose amounts.

## Hosted Robinhood Testnet

The native Vercel deployment runs the key policy inside a Node.js function. Upstash Redis holds the authenticated ciphertexts, operation records, disclosure permissions and audit entries. It also holds one encrypted copy of the BFV, RSA and HMAC keys and a marker that identifies that copy. The AES-256-GCM wrapping key comes from the server environment variable `ZENO_TESTNET_KMS_WRAPPING_KEY`. The encryption binds the wrapped keys to the Testnet ledger namespace. An operator approves settlement using its wallet.

Keep a private backup of the original wrapping key separate from the Redis backup. To restore the trial, use a consistent copy of the ledger, wrapped keys and identity marker, the same configured namespace and the verified deployment manifest. The chain stores commitments. Recovering balances requires the matching encrypted records and their original keys. An administrator with access to the running function can read asset amounts. [Robinhood deployment guide](robinhood-deployment.md)

## Disk-backed installations

For the supported local production preview, run `npm run build` and `npm start` from the checkout with its `scripts`, `lib` and installed dependencies available. Node loads the separate policy worker with the pinned `tsx` runtime dependency. At startup the worker authenticates an existing encrypted ledger record and refuses to replace a missing key when encrypted records are already present.

Use Node.js 24, the repository's installed dependencies including `tsx`, and the local asset-enabled application. The first asset operation launches the policy process and atomically provisions a key file at `.zeno/asset-keys/keys-v1.json`. Set `ZENO_ASSET_KMS_DIR` to override its directory. The service requires owner-only permissions on the key directory and file (0700 and 0600). Only the admission public key is distributed to browsers. Recoverable backups must include the complete original key file, the matching protocol SQLite database and its committed journal state, deployment manifest and matching EVM state on both networks. Use a consistent snapshot with writes stopped or coordinated. Restoring these together allows the restarted service to read the existing authenticated records. A newly generated key cannot recover an old ledger.

The file holds secret material in local OS-protected storage. The web server and policy child run as the same OS user. Host administrators can access keys and decrypt records. Independent key directories or restoring the keys and records from different installations can prevent recovery. Threshold decryption remains a research objective. It would need joint key generation, authorized collective comparisons and refresh, plus a verified transition for existing ciphertexts.
