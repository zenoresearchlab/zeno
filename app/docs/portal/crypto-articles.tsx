import Link from "next/link";
import { DocTable, Flow } from "./elements";
import type { Article } from "./types";

export const cryptoArticles: Article[] = [
  {
    slug: "cryptography",
    title: "Cryptographic Foundations",
    headline: "The mathematics behind confidentiality.",
    summary: "ZENO uses homomorphic encryption to evaluate bounded integer operations. Signatures authorize requests, commitments identify state, and the holder of each decryption key determines who can read it.",
    sections: [
      {
        id: "fully-homomorphic-encryption",
        title: "Computing on ciphertext",
        body: <>
          <p>A homomorphic operation transforms ciphertexts so that decrypting the output gives the corresponding operation on the inputs. With BFV, a browser can encrypt 17 and 25 separately, ask a server to add them, and use its secret key to read 42. Randomized encryption gives fresh ciphertexts even when a number repeats.</p>
          <p>BFV represents messages in a polynomial ring. Its security relies on the difficulty of distinguishing noisy algebraic samples involving a secret polynomial from random samples, under the Ring Learning With Errors assumption. The noise supports confidentiality but limits the arithmetic a ciphertext can tolerate before decryption becomes unreliable. <a href="https://eprint.iacr.org/2012/144">Fan and Vercauteren’s construction</a></p>
          <p>Fully homomorphic encryption describes a family of techniques. ZENO implements a bounded BFV evaluator. The developer interface exposes addition, subtraction and a single multiplication on two fresh inputs. Asset range checks use encrypted arithmetic followed by opening and refresh inside a trusted service. General encrypted comparisons, conditional selection and bootstrapping remain outside these interfaces. <Link href="/docs/protocol/engine">Engine workflow</Link></p>
        </>,
      },
      {
        id: "bfv-parameters",
        title: "Two BFV parameter profiles",
        body: <>
          <DocTable headers={["Property", "Developer Engine", "Confidential assets"]} rows={[
            ["Plaintext modulus", "1,032,193 (20 bits)", "274,877,816,833 (38 bits)"],
            ["Plaintext representation", "One integer from 0 to 255 per client input. Subtraction uses signed decoding.", "Six-decimal base units. One scalar and two sets of 34 comparison lanes."],
            ["Evaluation", "Add, subtract or multiply. An unrelinearized product has three polynomials.", "One addition or subtraction per balance update. The KMS checks the result and re-encrypts it."],
            ["Ciphertext bytes", "131,185 per fresh input or linear result. A product occupies 196,721.", "131,185 inside an authenticated asset envelope, before base64 and JSON overhead."],
          ]} />
          <p>Both profiles use polynomial modulus degree 4,096. The key-level coefficient primes are 68,719,403,009, 68,719,230,977 and 137,438,822,401. Their product is 109 bits. Fresh data ciphertexts use two primes with a 72-bit product. SEAL’s <code>tc128</code> parameter check targets 128-bit classical security for its assumed secret distribution. It supplies no measured quantum security level for ZENO. <a href="https://github.com/microsoft/SEAL/blob/v4.1.2/native/src/seal/util/hestdparms.h">SEAL security parameters</a></p>
          <p>BFV arithmetic wraps modulo the plaintext prime. Valid fresh developer inputs keep one operation within the signed decoding range. Asset admission and balance checks enforce a ceiling of 10,000,000,000 base units. Combining keys, contexts or arbitrary-depth calculations requires separate analysis. <Link href="/docs/cryptography/key-management">Encryption contexts and keys</Link></p>
        </>,
      },
      {
        id: "primitives",
        title: "Encryption, signatures and commitments",
        body: <DocTable headers={["Mechanism", "Role in ZENO"]} rows={[
          ["Public-key encryption", "The browser encrypts a transfer amount with the admission service’s RSA-OAEP public key. That service holds the private key. The developer Engine uses a different public/secret BFV pair generated in the tab."],
          ["Symmetric protection", "A symmetric cipher uses the same secret on both sides. HTTPS protects traffic with negotiated session keys. The application’s HMAC-SHA-256 also uses a shared secret, specifically to authenticate asset records without hiding their contents."],
          ["Hashes and commitments", "SHA-256 identifies Engine input and output bytes. Keccak-256 identifies authenticated asset envelopes and domain-bound requests. A reference lets a verifier check which bytes or request a record names."],
          ["Digital signatures", "EOA wallet signatures authenticate sign-in and EVM transactions. Contracts check the caller’s authority for settlement. Signature verification establishes who authorized the action."],
          ["Programmable authorization", "The asset service checks the wallet session, operation, reader and grant expiry before releasing an amount. The operator, key service and chain each enforce different parts of the workflow."],
        ]} />,
      },
      {
        id: "runtime-review",
        title: "Runtime dependency review",
        body: <>
          <p>The 4 December 2026 review found <code>node-seal</code> 6.0.3 pinned in the lockfile. Its browser and Node WebAssembly bindings embed Microsoft SEAL 4.1.2. Microsoft designated 4.4.0 a critical security update covering untrusted input and native memory safety. Its latest published release at the time of review was 4.7.3. <a href="https://github.com/microsoft/SEAL/blob/v4.4.0/CHANGES.md">Security release notes</a> · <a href="https://github.com/microsoft/SEAL/releases/tag/v4.7.3">SEAL 4.7.3</a></p>
          <p>The published <code>node-seal</code> 7.0.0 release changes its JavaScript API and still identifies SEAL 4.1.2 as its underlying version. ZENO’s size, format and context checks narrow the accepted input, but upstream defects still merit a runtime upgrade. Validate a maintained binding in both browser and Node against copies of existing keys, stored ciphertexts, commitments and rejection tests before migrating the mock ledger. <a href="https://github.com/s0l0ist/node-seal/blob/4ce8dcb27ecf9eb4908278cad04db78cef7d56aa/README.md">Tagged binding documentation</a></p>
        </>,
      },
      {
        id: "guarantees",
        title: "What the arithmetic establishes",
        body: <p>Successful decryption under the expected key gives a value. Establishing that the server ran the requested computation, authenticating a cross-chain message and reconciling custody require separate checks. Public addresses and timing remain visible. The USDG vault candidate uses zero-knowledge proofs for balance changes in development. The Engine currently produces no proof of its BFV computation. <Link href="/docs/security#execution-verification">Execution verification</Link></p>,
      },
    ],
  },
  {
    slug: "cryptography/key-management",
    title: "Key Management",
    headline: "Who holds the decryption key?",
    summary: "Developer computations belong to a browser tab. Confidential asset accounts share a persistent key within a deployment so that the ledger can debit one account and credit another.",
    sections: [
      {
        id: "encryption-contexts",
        title: "Encryption contexts and ownership",
        body: <DocTable headers={["Question", "Individual computation", "Shared asset ledger"]} rows={[
          ["Who creates the key?", "The originating tab generates a fresh BFV pair and a key identifier.", "The KMS provisions a BFV secret, a separate RSA ingress pair and an HMAC secret. Its context identifier fingerprints the RSA public key."],
          ["Where is it held?", "The BFV secret remains in tab memory. The server stores ciphertexts and metadata.", "On hosted Robinhood Testnet, Redis stores an encrypted copy of the asset keys. A Vercel server secret unlocks it. A disk-backed installation keeps its keys in an owner-only file."],
          ["What does the evaluator receive?", "Public parameters and serialized ciphertexts. The exposed operations require no rotation or relinearization keys.", "The key-free evaluator receives the public BFV profile and encrypted operands. The worker authenticates inputs and recomputes the expected candidate."],
          ["Who can decrypt?", "The active tab holding the matching secret. The authenticated API restricts access to stored result bytes.", "The KMS opens admitted units, candidate balances, validation lanes and authorized disclosures. An administrator with access to its host can obtain the secrets."],
          ["How long does it last?", "The account-bound key is discarded when the tab reloads or closes, or the wallet is cleared. History can survive loss of decryption access.", "The same asset keys must survive restarts and redeployments for the lifetime of the confidential balances."],
          ["What recovery exists?", "The application has no export, client backup or later recovery of a lost tab key.", "The hosted trial needs a consistent copy of its Redis ledger and encrypted keys, the original wrapping secret, namespace and verified manifest. Disk-backed deployments need the matching key file, SQLite ledger and chain checkpoint."],
        ]} />,
      },
      {
        id: "asset-key-service",
        title: "Inside a balance transition",
        body: <Flow label="Implemented asset key workflow" steps={[
          { title: "Admit", detail: "The browser seals private base units using RSA-OAEP-3072 with SHA-256. The label binds the key ID and request digest. The KMS opens and range-checks the units, then creates an authenticated BFV amount." },
          { title: "Evaluate", detail: "The evaluator adds or subtracts packed ciphertexts. The KMS authenticates the operands, checks their scopes and matches the candidate to its own evaluation." },
          { title: "Refresh", detail: "The KMS opens the candidate, checks the comparison lanes and encrypts a fresh balance. It sees the numerical balance during this step." },
          { title: "Settle", detail: "The authorized operator commits the resulting references onchain. A holder or eligible reader can request a separate disclosure under the service policy." },
        ]} />,
      },
      {
        id: "authorization-and-recovery",
        title: "Access, compromise and recovery",
        body: <>
          <p>The key service checks the wallet session before opening a balance or transfer amount. A wallet may reveal its own balance on its session network. Senders may reveal their transfer amount, and recipients gain access after settlement. A sender can grant another wallet time-limited access to one completed Send or Bridge. The service rechecks delegated access and records the disclosure before returning the value. Recipients retain any plaintext already received.</p>
          <p>On hosted Robinhood Testnet, the policy runs inside a Vercel function. Redis holds the keys encrypted with AES-256-GCM, and Vercel holds the wrapping secret. The function opens the keys in memory and can see amounts during admission, balance updates and disclosure. The settlement operator signs commitments with its own wallet.</p>
          <p>A disk-backed installation runs a policy worker over private IPC. The web process and worker share an operating-system user. In either setup, losing the original keys or encrypted records can block settlement even when the onchain commitments survive.</p>
        </>,
      },
      {
        id: "distributed-key-management",
        title: "Distributed key management research",
        body: <p>A threshold design would require independently administered holders to generate a joint key and authorize partial decryptions under a reviewed protocol. It also needs a private input-admission path, a replacement for the current plaintext range check and refresh, and a way to migrate outstanding balances. Share recovery, rotation, quorum loss and recipient-bound disclosure need end-to-end tests before such a design can protect funds. Reconstructing the secret on one server would leave that server able to read every balance. <a href="https://csrc.nist.gov/projects/threshold-cryptography">NIST threshold cryptography research</a></p>,
      },
    ],
  },
  {
    slug: "cryptography/post-quantum",
    title: "Post-Quantum Cryptography",
    headline: "Confidentiality in a post-quantum world.",
    summary: "The future of financial infrastructure requires more than connectivity and confidentiality. It also requires cryptographic mechanisms capable of adapting to an evolving security landscape.",
    sections: [
      {
        id: "quantum-resilience",
        title: "What would a quantum computer change?",
        body: <>
          <p>ZENO’s encrypted computation architecture is built around lattice-based cryptographic foundations, which provide a meaningful connection to post-quantum cryptography. Our long-term research direction explores how quantum-resistant authentication, secure key establishment, distributed key management, and cryptographic agility can strengthen confidential interoperability.</p>
          <p>With a sufficiently capable fault-tolerant quantum computer, Shor’s algorithm could solve the factoring and discrete-logarithm problems that protect RSA and elliptic-curve keys. The risk has two timelines. A captured admission ciphertext may hold information worth decrypting years later, often called “harvest now, decrypt later.” A compromised wallet or operator signing key would instead allow new authorizations. Upgrading encryption alone would leave that signing path exposed. <a href="https://www.nist.gov/cybersecurity-and-privacy/what-post-quantum-cryptography">NIST introduction to post-quantum cryptography</a></p>
          <p>Appropriately parameterized lattice schemes are candidates for quantum resilience because no efficient quantum algorithm is known for their underlying problems. Concrete security depends on the dimension, modulus, error and secret distributions, and attack cost model. BFV’s configured classical target and an observed ciphertext noise budget answer different questions. Neither measures an end-to-end quantum security level. <a href="https://homomorphicencryption.org/security-guidelines/">Homomorphic encryption security guidelines</a></p>
        </>,
      },
      {
        id: "cryptographic-inventory",
        title: "Cryptographic inventory",
        body: <DocTable headers={["Component", "Current algorithm", "Purpose", "Quantum exposure", "Status", "Migration direction"]} rows={[
          ["Engine and asset accounting", "BFV over Ring-LWE", "Exact encrypted arithmetic", "Concrete quantum cost unassessed", "Experimental", "Review lattice estimates and a patched runtime."],
          ["Amount admission", "RSA-OAEP-3072 / SHA-256", "Seal amount to the KMS", "Recorded amounts face future RSA key recovery", "Implemented", "Authenticate a reviewed hybrid key-establishment and encryption profile."],
          ["Wallet and user transactions", "secp256k1 ECDSA", "SIWE and EVM authorization", "Future discrete-log attacks threaten signing keys", "Implemented", "Research account-level PQ verification with explicit recovery rules."],
          ["Operator settlement", "EVM transaction signature", "Authorize state commitments", "Single classical signing authority", "Implemented", "Research hybrid attestations and enforce the chosen authority onchain."],
          ["Local cross-chain messages", "Keccak-256 domain binding, source receipt and operator transaction", "Identify requests and authorize destination delivery", "Depends on the operator key and both chains", "Local only", "Verify peer configuration and explore PQ-authenticated messages."],
          ["Transport", "Deployment-negotiated HTTPS/TLS", "Protect API traffic", "Depends on the actual TLS termination and handshake", "Deployment-specific", "Measure deployment support for authenticated hybrid TLS."],
          ["State references and record authentication", "SHA-256, Keccak-256, HMAC-SHA-256", "Identify bytes and authenticate asset envelopes", "Quantum costs differ for preimages, collisions and MAC forgery", "Implemented", "Version digest and MAC suites and review output lengths per use."],
          ["Asset key custody", "Single KMS holding BFV, RSA and HMAC secrets", "Admission, refresh and authorized opening", "Host compromise already exposes keys classically", "Implemented", "Independent holders, distributed generation and audited migration."],
        ]} />,
      },
      {
        id: "research",
        title: "Key establishment and message authentication",
        body: <>
          <p><strong>ML-KEM</strong> establishes a shared secret. In a future admission channel that secret could feed a reviewed authenticated-encryption construction bound to the deployment, session and recipient. The design must authenticate the peer, protect against replay and enforce the selected suite. BFV would continue to handle arithmetic. <a href="https://csrc.nist.gov/pubs/fips/203/final">NIST FIPS 203</a> · <a href="https://csrc.nist.gov/pubs/sp/800/227/final">NIST recommendations for KEMs</a></p>
          <p><strong>ML-DSA</strong> could authenticate Gateway messages or operator receipts. A hybrid verifier would require both the classical and post-quantum signatures over the same versioned request, chain domains, commitments, nonce and expiry. Off-chain verification leaves current EVM spending authority intact. Protecting transactions also requires a compatible account and an onchain validation policy. <a href="https://csrc.nist.gov/pubs/fips/204/final">NIST FIPS 204</a></p>
          <p>Wallet developers can use the standalone SDK to sign and verify off-chain messages with ML-DSA-65 or SLH-DSA-SHA2-256f. ZENO sign-in and settlement use classical EVM signatures. Post-quantum channels, hybrid authorization and threshold asset keys remain research profiles for the protocol. <Link href="/docs/developers/sdk#wallet-toolkit">Wallet SDK workflows</Link></p>
          <p><strong>ZENO does not currently claim complete post-quantum security. Quantum resilience is a long-term protocol development objective that requires strengthening cryptographic dependencies across the complete system.</strong></p>
        </>,
      },
    ],
  },
  {
    slug: "security",
    title: "Security Model",
    headline: "Security through explicit assumptions.",
    summary: "The chain checks who may settle and which commitment may change. The operator and key service determine whether the encrypted financial transition is correct. Their privileges, and the information each actor can observe, define the current trust model.",
    sections: [
      {
        id: "actors",
        title: "Actors and permissions",
        body: <DocTable headers={["Actor", "Responsibility and access"]} rows={[
          ["User and external wallet", "The user approves wallet sign-in and asset transactions. Privy connects the wallet. Wallet software controls signing access and sees the messages and transaction details it presents."],
          ["Application backend", "Checks sessions, prepares transactions, indexes events and stores ciphertexts, grants and metadata. It handles authorized plaintext disclosures in transit to the reader."],
          ["Engine evaluator", "Computes on supported BFV ciphertexts using public parameters. The standalone evaluator lacks the browser decryption key."],
          ["Asset key service and host", "Opens asset inputs, validates and refreshes balances, and enforces disclosure policy. The host administrator controls its persistent secrets and database."],
          ["Settlement operator", "Signs onchain encrypted state updates and controls local pairing. Its signing key alone does not decrypt an envelope. A single deployment can give the same administrator custody and operator access."],
          ["Relayer and message verifier", "On the local route the worker checks configured endpoints, canonical source receipts and domain-bound IDs, then submits delivery under operator authority. Independent consensus verification is absent."],
          ["Contracts and blockchain", "Contracts enforce caller permissions, pending status, previous commitments and replay checks. The network orders and confirms transactions. The application trusts its RPC observations of that chain."],
        ]} />,
      },
      {
        id: "privacy-boundaries",
        title: "Who can see what?",
        body: <>
          <p>Every onchain operation exposes the participating addresses, chain, contracts, order and approximate time. Endpoint calls also expose request IDs and ciphertext references. Infrastructure that serves the wallet or API can associate request timing with network metadata. The matrix describes ordinary role permissions. Control of the host can combine those views.</p>
          <DocTable headers={["Operation", "Public observer", "Participants", "Settlement operator", "Asset KMS", "Disclosure grantee"]} rows={[
            ["Shield", "Depositor, public amount and custody movement", "Owner knows deposit and can reveal balance", "Public amount and commitments", "Units and refreshed balance", "Public deposit information"],
            ["Confidential Send", "Sender, recipient and references", "Sender knows amount. Recipient may reveal it after settlement.", "Request, route and commitments", "Amount and resulting balances", "Amount for the granted operation"],
            ["Local Bridge", "Endpoints, both chains, addresses, linked request and timing", "Sender knows amount. Recipient may reveal after completion.", "Source debit and destination credit references", "Amount and refreshed balances", "Amount for the granted bridge"],
            ["Unshield", "Recipient, redemption amount and token payout", "Owner knows withdrawal and remaining balance on reveal", "Public amount and commitments", "Debit and resulting balance", "Public redemption information"],
            ["Balance reveal", "No additional public transaction. Onchain balance reference remains visible.", "Owner receives plaintext for their account", "Signing role has no balance-read grant", "Opens the current balance", "A transfer grant gives no balance access"],
            ["Standalone Engine", "API-only execution has no public transaction", "Originating tab decrypts the result", "No signing role in standalone computation", "Separate from the Engine context", "Asset grants give no result key"],
          ]} />
          <p>Disclosure audit events record actor, reader, resource reference and time. This data can identify relationships. The log is held by the application host and provides no independent tamper-evidence. Expiry and revocation stop future authorized reads. Copies of a value already shown to someone remain outside protocol control.</p>
        </>,
      },
      {
        id: "threat-model",
        title: "Threats, checks and residual risks",
        body: <DocTable headers={["Threat", "Implemented check", "Residual risk"]} rows={[
          ["Malicious client or invalid ciphertext", "The Engine enforces allowed contexts, operation names, byte lengths, parameter shapes and nontransparent inputs. Asset admission binds and range-checks units and authenticates records.", "A structurally valid developer ciphertext proves neither its plaintext range nor common ownership of the claimed key."],
          ["Compromised wallet, tab or key host", "Sign-in binds a single-use nonce to the account, origin and chain. The nonce expires after five minutes and a session after eight hours. The KMS checks disclosure scope.", "A stolen valid session can request permitted disclosures. A compromised tab can expose its input or BFV key. The host can read shared asset secrets."],
          ["Dishonest operator or compromised relayer", "Only the pinned caller can settle. The worker checks the source record and endpoint pairing.", "A malicious authorized signer can attest a false balance or remote credit. There is no independent onchain proof of the hidden calculation."],
          ["Replay, duplicate or competing settlement", "Domain-bound IDs, one-use request records, destination replay checks and previous-state commitments guard each transition.", "Safety still depends on correct chain identity, canonical state, endpoint configuration and the operator for the underlying amount."],
          ["Reorganization, outage or data loss", "The worker checks source receipts and canonical block hashes. Public installation checks require finalized state. Persisted requests can resume after interruption.", "Reorganization beyond the assumed confirmation policy can invalidate evidence. Loss of the operator, key store or matching ledger can delay redemption or delivery."],
          ["Quantum-capable adversary", "Current BFV uses a lattice-based profile with a classical security target.", "RSA admission and ECDSA signing remain vulnerable to a sufficiently powerful quantum computer."],
        ]} />,
      },
      {
        id: "execution-verification",
        title: "What a receipt establishes",
        body: <DocTable headers={["Evidence", "What a verifier can establish"]} rows={[
          ["Envelope MAC", "A holder of the asset HMAC key authenticated the record’s type, scope, key ID and ciphertext. Only parties with that shared secret can check the MAC."],
          ["Ciphertext or result digest", "Matching bytes reproduce the stored reference. A different computation can also have a perfectly valid digest."],
          ["Operator-signed transaction", "The designated account authorized the included commitment update. ZENO has no portable V2 receipt bearing an independent operator signature over the entire computation."],
          ["Confirmed transaction", "The selected chain accepted the state transition under its contract rules and finality assumptions."],
          ["Proof of correct execution", "The USDG vault candidate verifies Groth16 proofs of balance arithmetic in development. The mock-token profile relies on its operator for settlement. The Engine’s BFV calculations and the browser’s educational checksums have no execution proof."],
        ]} />,
      },
      {
        id: "asset-accounting",
        title: "Backing, pending requests and finality",
        body: <>
          <p>The canonical vault escrows the six-decimal mock token. A Shield checks the actual token movement and records a pending deposit. The local vault reserves space under its aggregate cap at request time. The Robinhood vault bounds each request and enforces its aggregate issuance cap at settlement. Pending Robinhood deposits can exceed remaining issuance capacity. Settlement moves an accepted deposit into backing. The owner may cancel a pending deposit and recover escrow. A pending Unshield reserves no public payout. Successful canonical settlement commits its encrypted debit and releases the exact public amount atomically.</p>
          <p>A settled outbound bridge debit becomes an amount in transit until the destination accepts that request ID once. The source owner can no longer cancel a committed debit. The intended accounting identity is that all settled confidential balances plus in-transit units equal issued backing. Public reserve reconciliation separately compares vault tokens with issued backing and pending deposits at one checkpoint. Surplus tokens do not issue confidential units. The chain cannot sum the hidden accounts, so agreement between these totals still depends on honest settlement.</p>
          <p>The local operator pairs the endpoints and submits settlements. Public mock endpoints pin their operator at installation. The current asset endpoints expose neither a proxy upgrade nor operator rotation. Application-level deposit limits and exit-only mode affect new service-generated requests. Prepared calldata and direct contract calls remain subject to the deployed contract rules. <Link href="/docs/assets">Confidential assets</Link></p>
        </>,
      },
      {
        id: "known-limitations",
        title: "Deployment and review limits",
        body: <p>The bidirectional asset bridge operates on local chains 31337 and 31338. The Robinhood public profiles require a verified single-chain mock installation and operator service. The Sepolia preflight inspects LayerZero endpoint configuration. It cannot authorize ZENO transfers. The current dependency gap, single-host keys, limited recovery and absence of an independent production security review leave real-value custody outside the supported scope. <Link href="/docs/cryptography#runtime-review">Runtime review</Link> · <Link href="/docs/status">Implementation status</Link></p>,
      },
    ],
  },
];
