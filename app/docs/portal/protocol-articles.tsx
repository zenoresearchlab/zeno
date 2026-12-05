import Link from "next/link";
import type { Article } from "./types";
import { CodeBlock, DocTable, Flow } from "./elements";

export const protocolArticles: Article[] = [
  {
    slug: "protocol/architecture",
    title: "Architecture",
    headline: "Four components. One confidentiality layer.",
    summary: "The location of the keys determines who can see a value. The path to settlement determines which wallet, service and chain must agree to a state change.",
    sections: [
      {
        id: "components", title: "The four components",
        body: <DocTable headers={["Component", "Responsibility"]} rows={[
          [<Link key="gateway" href="/docs/protocol/gateway">ZENO Gateway</Link>, "Coordinates requests between verified local endpoints, tracks delivery and releases routed results after registration."],
          [<Link key="engine" href="/docs/protocol/engine">ZENO Engine</Link>, "Evaluates supported integer operations on BFV ciphertexts. Its developer workspace and the asset ledger use separate keys and parameters."],
          [<Link key="contracts" href="/docs/developers/contracts">ZENO Contracts</Link>, "Authorize callers, hold mock tokens, record message delivery and commit references to encrypted state."],
          [<Link key="sdk" href="/docs/developers/sdk">ZENO SDK</Link>, "Connects browser code on the workspace origin to the wallet session, encryption routines, transaction review and protocol APIs."],
        ]} />,
      },
      {
        id: "standalone-compute", title: "Standalone encrypted computation",
        body: <><Flow label="A calculation in the Engine workspace" steps={[
          { title: "Browser", detail: "The signed-in tab generates a BFV key pair and encrypts two integers." },
          { title: "Engine server", detail: "The evaluator applies the requested operation to the ciphertexts using public parameters and saves the encrypted result for the signed-in wallet." },
          { title: "Original tab", detail: "The authenticated wallet retrieves the ciphertext. Its tab-held key opens the result." },
        ]} /><p>This path needs a wallet session and a running evaluator. It requires no blockchain transaction. The user trusts the browser with the inputs and the evaluator to apply the selected operation correctly.</p></>,
      },
      {
        id: "asset-management", title: "Confidential asset management",
        body: <><Flow label="A same-chain confidential transfer" steps={[
          { title: "Wallet and browser", detail: "The browser seals the amount to the asset key service. The wallet signs a request carrying its commitment." },
          { title: "Evaluator and key service", detail: "The evaluator calculates encrypted balance changes. The trusted key service opens, checks and refreshes the records." },
          { title: "Asset endpoint", detail: "The operator submits the new commitments. The contract checks the pending request, operator and previous account references." },
        ]} /><p>The hosted Robinhood Testnet trial stores authenticated encrypted records in Redis. Disk-backed installations use SQLite. The endpoint holds the current references, and the canonical vault holds the underlying mock token. The asset key service can see admitted amounts and refreshed balances. Asset disclosure uses its wallet policy and survives closing a tab.</p></>,
      },
      {
        id: "routed-compute", title: "Cross-chain encrypted computation",
        body: <Flow label="A compute request from local chain 31337 to 31338" steps={[
          { title: "Source · 31337", detail: "The wallet signs the Gateway transaction. A Dispatched event commits to the payload already registered with the Engine." },
          { title: "Relay and receiver · 31338", detail: "The trusted operator verifies the source event and delivers the request to the destination receiver." },
          { title: "Engine and receiver", detail: "The Engine evaluates off-chain. The operator registers the output digest on the receiver before the Gateway releases the result." },
          { title: "Original tab", detail: "The sending wallet retrieves and decrypts the result in its original encryption context." },
        ]} />,
      },
      {
        id: "cross-chain-assets", title: "Cross-chain asset settlement",
        body: <><Flow label="A bridge transfer between the paired local asset endpoints" steps={[
          { title: "Origin endpoint", detail: "The wallet requests a bridge. The operator settles its debit against the sender’s current balance reference." },
          { title: "In transit", detail: "The asset relay verifies the source request and settlement. The canonical vault still holds the backing." },
          { title: "Peer endpoint", detail: "The operator submits a credit under the same transfer ID. The peer accepts it once against the recipient’s current balance reference." },
        ]} /><p>The asset relay uses the paired asset contracts and the shared asset key. Gateway messaging uses its own receiver and message format. Both local services rely on a trusted operator observing the correct chain.</p></>,
      },
      {
        id: "future-model", title: "Proposed public architecture",
        body: <><Flow label="Research direction for a future public route" steps={[
          { title: "Public source", detail: "Bind a request and its prior asset state to a versioned receipt under a specified finality policy." },
          { title: "Independent verification", detail: "Verify the remote debit and authorize the transition across distinct trust domains." },
          { title: "Public destination", detail: "Credit once against verified backing and recover interrupted deliveries across both networks." },
        ]} /><p>Public transport, independent transition verification and distributed key custody are research and engineering milestones. The working local routes and standalone Robinhood ledgers use the trust models described above. <Link href="/docs/research">Protocol research and roadmap</Link></p></>,
      },
    ],
  },
  {
    slug: "protocol/gateway",
    title: "Gateway",
    headline: "Confidential communication across networks.",
    summary: "The Gateway binds a wallet request to a source event, delivers it to a receiver, and, for compute requests, coordinates registration and release of the encrypted result.",
    sections: [
      {
        id: "route", title: "Supported route",
        body: <><p>The implemented messaging route runs from a local Anvil source on chain <code>31337</code> to a local Anvil destination on <code>31338</code>. The route must be enabled and both endpoints must pass the manifest, network, deployment and contract checks. The recipient is the wallet that prepared the encrypted inputs.</p><p>A public Robinhood asset installation supports its own single-chain operations. Public testnet and mainnet Gateway transport remain unavailable. The local relay is a repository implementation. <Link href="/docs/deployments">Networks and deployments</Link></p></>,
      },
      {
        id: "message", title: "What a message carries",
        body: <><DocTable headers={["Record", "Fields and location"]} rows={[
          ["Engine payload", "SQLite holds two serialized ciphertexts. A SHA-256 commitment binds their hashes, the BFV context, key ID, owner and operation."],
          ["Message ID", "Keccak-256 over a version domain, source chain and gateway, destination chain and receiver, sender, nonce, payload commitment, recipient and compute flag."],
          ["Source event", "Dispatched carries the ID, sender, receiver, nonce, commitment, recipient and compute flag. The encrypted operands stay off-chain."],
          ["Request history", "The server retains the operation, mode, timestamps, status, transaction hashes, and any execution ID and output digest."],
        ]} /><p>An encrypted message delivers a reference to the receiver. An encrypted computation additionally requests one Engine operation and a registered result. The chain exposes the participants, route, commitments and mode.</p></>,
      },
      {
        id: "lifecycle", title: "Message lifecycle",
        body: <DocTable headers={["Gateway timeline", "What happened"]} rows={[
          ["Inputs encrypted → Awaiting signature", "The browser registers the payload. The Gateway binds it to one request and estimates fees for the source transaction."],
          ["Awaiting source confirmation", "A submitted transaction can be pending. The wallet signs the source call and the relay checks its sender, recipient endpoint and calldata."],
          ["Source confirmed → Message verified", "The source receipt succeeded. The relay checks the canonical block hash and matches the Dispatched event fields against the request."],
          ["Delivered", "A message-only request ends after the destination operator delivers it. The receiver recomputes the domain-bound ID and rejects duplicate delivery."],
          ["Destination received → Computing", "For a compute request the receiver accepts the message. The Engine then evaluates the registered ciphertexts off-chain."],
          ["Result available", "The receiver records the output digest. The Gateway associates that digest with the completed execution and releases the ciphertext for authorized retrieval."],
        ]} />,
      },
      {
        id: "recovery", title: "Recovery and verification",
        body: <><p>Open the message in Gateway Activity and choose <strong>Check / resume delivery</strong>. A <code>Retryable</code> request can be reconciled by its ID after an RPC, relay or execution interruption. The service checks the source event and destination state before submitting again. A reverted source transaction or failed evaluation can end in <code>Failed</code> and require fresh inputs.</p><p>One confirmed local block satisfies this adapter. The destination contract authenticates the operator and message domain. The operator is responsible for checking remote inclusion and the evaluator is responsible for the arithmetic. The registered digest identifies the output bytes. Recovering delivery after a browser reload cannot recover the lost decryption key. <Link href="/dashboard/gateway">Open Gateway</Link></p></>,
      },
    ],
  },
  {
    slug: "protocol/engine",
    title: "Engine",
    headline: "Compute without disclosure.",
    summary: "The developer Engine evaluates one addition, subtraction or multiplication of two encrypted integers. The evaluator receives the ciphertexts and the operation. Only the originating tab holds the key to the result.",
    sections: [
      {
        id: "profile", title: "BFV execution profile",
        body: <DocTable headers={["Parameter", "Developer Engine"]} rows={[
          ["Implementation", "Microsoft SEAL BFV via node-seal and WebAssembly in the browser and Node.js. Its context ID is zeno:bfv:n4096:t20:tc128:v1."],
          ["Polynomial degree and security", "N = 4,096 with SEAL’s tc128 security setting. The coefficient modulus uses CoeffModulus.BFVDefault(4096, tc128), with 36-, 36- and 37-bit primes at the key level."],
          ["Plaintext modulus", "PlainModulus.Batching(4096, 20) selects t = 1,032,193 with the pinned library. The client encodes each integer into its own batched plaintext."],
          ["Inputs and outputs", "Two unsigned integers from 0 through 255. Addition yields 0 to 510, subtraction −255 to 255, and multiplication 0 to 65,025. The browser decodes the signed first slot."],
          ["Evaluation keys", "The client generates a BFV public/secret key pair. For these operations the server needs only the public parameters. A product is returned as a three-component ciphertext without relinearization."],
        ]} />,
      },
      {
        id: "execution", title: "Run an encrypted addition",
        body: <><p>Open the Engine and sign in with your wallet. Enter 17 and 25, choose addition and select <strong>Execute Encrypted Computation</strong>. When execution completes, select <strong>Decrypt Result</strong> in the same tab to see 42. This standalone calculation runs off-chain and requires no gas. <Link href="/dashboard/engine">Try encrypted computation</Link></p><p>To run the same calculation with the browser SDK, use a signed-in browser module.</p><CodeBlock language="typescript" code={`import { connectProtocolClient } from "@zenoresearchlab/sdk";

const client = await connectProtocolClient();
const { payloadId } = await client.encrypt(17, 25, "add");
const execution = await client.execute(payloadId);
if (execution.status === "completed") {
  const sum = await client.decrypt(execution); // 42
}`} /><p>The Console’s Executions and Ciphertexts views show the execution identifiers, operation and ciphertext references available to your wallet.</p></>,
      },
      {
        id: "keys-and-results", title: "Input validation and result access",
        body: <><p>The browser serializes uncompressed SEAL ciphertexts and base64-encodes them for the API. The server checks the wallet recipient, context ID, key and payload identifiers, operation, pair size, encoding, envelope dimensions and successful deserialization. It rejects transparent ciphertexts. The browser enforces the numerical input range. Ciphertext format checks alone cannot establish a hidden input’s value.</p><p>On Vercel the standalone Engine stores encrypted inputs and results in Redis. They expire 24 hours after the inputs are registered. A local installation stores them in SQLite. Only the originating tab holds the decryption key. Reloading the page, disconnecting or changing wallets clears it. Signing in again lets the owner inspect unexpired records, which remain encrypted.</p></>,
      },
      {
        id: "limits", title: "Execution limits and asset keys",
        body: <><p>The API accepts one arithmetic operation per registered pair. It provides no general program interface, encrypted branching, rotations, bootstrapping or proof of correct evaluation. An onchain result digest is available for a routed execution. A standalone execution works entirely off-chain.</p><p>Confidential assets use a separate 38-bit batching plaintext modulus, a persistent service-held key, six-decimal units and an interactive range check. Their admission, settlement and disclosure rules differ from the developer Engine. <Link href="/docs/assets#transfers">Confidential transfers</Link></p></>,
      },
    ],
  },
  {
    slug: "developers/contracts",
    title: "Smart contracts",
    headline: "What the contracts enforce.",
    summary: "ZENO’s Solidity contracts hold the canonical mock asset, commit account state and authenticate local messages. Each entry point has a specific caller and an explicit boundary between onchain checks and operator decisions.",
    sections: [
      {
        id: "local-messaging", title: "Local messaging contracts",
        body: <><p>The bootstrap installs <code>SourceGateway</code> on 31337 and <code>CrossChainReceiver</code> on 31338. An authenticated user can also deploy a receiver on the local destination through the Contracts workspace. The Gateway verifies its deployment, source domain and operator before accepting it as a target.</p>
          <DocTable headers={["Call", "Authority and effect"]} rows={[
            [<code key="SourceGateway.send">SourceGateway.send</code>, "The sending wallet supplies receiver, nonce, payload commitment, recipient and compute flag. The recipient must equal the sender. A fresh domain-bound ID produces a Dispatched event."],
            [<code key="CrossChainReceiver.deliver">CrossChainReceiver.deliver</code>, "Only the configured operator can deliver. The receiver recomputes the ID with the configured source gateway and current destination. It records the recipient, delivery block and compute flag once."],
            [<code key="CrossChainReceiver.registerResult">CrossChainReceiver.registerResult</code>, "Only the operator can register a nonzero digest for a delivered compute request with an empty result. Clients can read resultOf(id) and the ResultRegistered event."],
          ]} /><p>The receiver authenticates its local caller. The relay checks the remote event against the source chain through RPC. <Link href="/docs/protocol/gateway#lifecycle">Gateway message lifecycle</Link></p></>,
      },
      {
        id: "encrypted-counter", title: "Experimental encrypted counter",
        body: <><p><code>EncryptedCounter</code> stores the current encrypted-state digest on 31338. Its owner can call <code>setEvaluator</code>. The designated evaluator can call <code>publishIncrement(request, previous, next)</code> once per request against the current digest. The update rejects an empty or unchanged next digest.</p><p>In the workspace, the evaluator selects a completed Gateway addition whose output is registered on the receiver. After initialization, an addition must reference the current ciphertext as an input. The contract relies on the evaluator to attest the arithmetic. A caller inspecting <code>encryptedState()</code> gets a digest.</p></>,
      },
      {
        id: "asset-endpoints", title: "Token custody and asset endpoints",
        body: <><DocTable headers={["Solidity source", "Contracts and responsibilities"]} rows={[
          [<code key="LocalConfidentialAsset.sol">LocalConfidentialAsset.sol</code>, "MockUSDC is the six-decimal local faucet token. Paired ConfidentialAssetEndpoint instances handle requests and state commitments. The canonical instance on 31337 holds the token. The satellite on 31338 accepts local transfers and bridges."],
          [<code key="RobinhoodConfidentialAsset.sol">RobinhoodConfidentialAsset.sol</code>, "RobinhoodAssetDeployment creates RobinhoodMockUSDC and RobinhoodAssetEndpoint in one transaction and emits Installed. Each verified Robinhood installation is a separate canonical ledger with no peer endpoint."],
          [<code key="PlannedExamples.sol">PlannedExamples.sol</code>, "IConfidentialTokenDesign and ISealedBidAuctionDesign are interface sketches. The workspace previews them as planned templates. Working asset custody uses the endpoints above."],
        ]} /><p>A wallet calls <code>request</code> to commit an intent, and may call <code>cancel</code> while it remains pending. The operator calls <code>settle</code>. The endpoint checks the expected previous balance reference and that the proposed next reference is fresh for that holder. Only the paired local implementation has <code>receiveBridge</code>. The contracts depend on the operator and key service for the meaning of each encrypted transition. <Link href="/docs/assets">Confidential asset operations</Link></p></>,
      },
      {
        id: "inspection", title: "Inspect your deployment",
        body: <><p>In the Contracts workspace, sign in on Local destination, select an available template and review the deployment quote. The application checks the wallet-signed transaction, receipt and deployed runtime before recording the contract. The SDK reads those records using the same signed browser session.</p><CodeBlock language="typescript" code={`import { connectProtocolClient } from "@zenoresearchlab/sdk";

const client = await connectProtocolClient();
const { deployments } = await client.contracts();
const counter = deployments.find((entry) => entry.kind === "EncryptedCounter");
if (counter) {
  const state = await client.inspectContract(counter.address);
  console.log(state.encryptedState, state.evaluator);
}`} /><p>To inspect a receiver, pass the verified receiver address and a matching Gateway message ID as the second argument. The response includes the recipient, reception block and registered digest. Redeploying the disposable chains creates a new installation. <Link href="/dashboard/contracts">Open Contracts</Link></p></>,
      },
    ],
  },
  {
    slug: "assets",
    title: "Confidential assets",
    headline: "Making confidential value interoperable.",
    summary: "Public settlement reveals who transacts and when. ZENO Assets demonstrates which financial details can remain private through encrypted balances, confidential transfer amounts and wallet-authorized disclosure.",
    sections: [
      {
        id: "asset-and-networks", title: "Asset and network scope",
        body: <><p>To try mock USDC in the public App, choose Robinhood Testnet and sign in with a wallet that holds test ETH for gas. Check the installation status before claiming tokens. Each mock installation has its own six-decimal faucet token and encrypted ledger. ZENO Assets labels its confidential balances cUSDC.</p><DocTable headers={["Installation", "Operations after verification"]} rows={[
          ["Robinhood Testnet · 46630", "Claim mock USDC, Shield, Send and Unshield on the same chain when the operator is active and admits your wallet. Each wallet can claim 1,000 mock tokens once per faucet."],
          ["Robinhood Mainnet · 4663", "The separate restricted mock trial requires wallet admission. Its mock token and vault have their own addresses. Wallet transactions spend real ETH."],
          ["Local canonical · 31337", "Shield, Send, Unshield and Bridge to 31338. The underlying mock tokens remain in this vault."],
          ["Local satellite · 31338", "Send and Bridge back to 31337. Return balances to the canonical chain for redemption."],
        ]} /><p>A mock vault accepts only its own faucet token, which has no redemption rights with Circle. Native USDG uses its own vault and release checks on Mainnet.</p><p><Link href="/app">Open ZENO Assets</Link> · <Link href="/docs/status#public-app">Check public deployment status</Link> · <Link href="/docs/deployments#native-usdg">Native USDG deployment</Link></p></>,
      },
      {
        id: "shield-unshield", title: "Shield and Unshield",
        body: <><h3>Shield a deposit</h3><ol>
          <li>On the canonical chain, enter a deposit amount. Review the exact token allowance if approval is required, then sign the separate Shield request.</li>
          <li>The vault transfers mock USDC from the wallet, checks the balance delta and records a pending deposit. At this point the tokens are in escrow and the confidential balance has not yet increased.</li>
          <li>The operator settles the request with a new balance commitment. The vault moves the amount from pending deposits to backing. The owner can cancel a still-pending Shield and recover the deposit.</li>
        </ol><h3>Unshield a redemption</h3><p>On the canonical chain, sign a request to redeem to your own wallet. The key service checks the proposed debit. Operator settlement updates the confidential balance commitment, reduces backing and releases the underlying tokens in one transaction. A pending or failed request still awaiting onchain settlement may be cancelled. A confirmed release appears in the wallet’s public token balance.</p><p>Both the amount and the wallet are public at deposit and redemption. Direct token transfers to the vault create surplus, without issuing a confidential balance. App-level exit-only admission permits redemption and self-directed return bridges. Completion still requires an available operator and key service.</p></>,
      },
      {
        id: "transfers", title: "Confidential transfers",
        body: <><p>For a same-chain Send, choose another wallet and enter an amount. The browser converts it to base units and seals it using RSA-OAEP with a label bound to the key and request. The trusted key service opens the envelope, validates the units, and produces an authenticated BFV amount record. The wallet then signs an onchain request carrying its commitment and a public amount field of zero.</p><p>The evaluator uses homomorphic subtraction for the sender and addition for the recipient. The key service authenticates the inputs, checks the computed transition, decrypts its comparison lanes and scalar, and refreshes the encrypted balance records. The operator submits both new references in one settlement. Stale previous references prevent that transaction from overwriting more recent balances.</p><p>Participants, request IDs, timing, transaction fees and commitments are observable onchain. Confidentiality of the transfer amount depends on the key service and host. <Link href="/docs/assets#disclosure">Who can open a transfer amount</Link></p></>,
      },
      {
        id: "bridge", title: "Cross-chain bridge",
        body: <><p>The bidirectional bridge operates between the paired local endpoints on 31337 and 31338. The source wallet chooses an amount and recipient, then signs its request. The operator settles the source debit, checks the confirmed source events and delivers a credit under the same request ID. The peer checks the transfer domain, caller, previous recipient reference and prior receipt before applying the credit.</p><DocTable headers={["Local example", "Balances and custody"]} rows={[
          ["Alice shields 1,000 on 31337", "After settlement Alice holds 1,000 cUSDC and the vault backs them with 1,000 mock USDC."],
          ["Alice bridges 250 to Bob on 31338", "After the debit Alice holds 750. Until the peer credits Bob, 250 are in transit. The vault continues to hold 1,000 tokens."],
          ["Bob returns 250 to himself on 31337", "After the return credit, Bob holds 250 on the canonical ledger and zero on the satellite. The same transfer cannot credit twice."],
          ["Bob redeems 250 on 31337", "Bob receives 250 public tokens. Alice’s remaining 750 match the remaining vault backing in this example."],
        ]} /><p>Activity distinguishes <code>awaiting wallet</code>, <code>pending</code>, <code>in transit</code> and <code>completed</code>, with <code>failed</code> and <code>cancelled</code> for other outcomes. Once debited, a bridge can be resumed using its original ID. A browser disconnect or delayed destination leaves funds in transit until the relay completes the credit. Confirmed source debits cannot be cancelled.</p><p>The custody snapshot compares escrow, backing and pending deposits on the canonical chain. Independently establishing all encrypted liabilities across chains would require evidence beyond that snapshot. The relay operator is trusted to attest the remote debit. <Link href="/docs/protocol/architecture#cross-chain-assets">Bridge execution flow</Link></p></>,
      },
      {
        id: "disclosure", title: "Programmable disclosure",
        body: <><DocTable headers={["Who can read", "What the service authorizes"]} rows={[
          ["Wallet owner", "Reveal the confidential balance for the authenticated wallet and chain. The server selects the current onchain reference and the key service checks the session and record scope."],
          ["Transfer participants", "The sending wallet can inspect its saved transfer. The recipient can read that transfer’s amount after settlement. Neither action grants access to another wallet’s balance."],
          ["Designated reader", "The sender can grant another address access to the amount of one completed Send or Bridge. The grant binds the operation, reader, purpose and expiry, up to 30 days."],
        ]} /><p>The sender can revoke a grant, and expired grants stop future reads. A reader can retain information already disclosed. The application records successful confidential balance and amount reads, grants and revocations in its audit database. The entries identify the actor, reader, subject, deployment and commitment. They omit the disclosed numbers.</p><p>The trusted service has access to the asset keys. Its API audit trail does not cover direct privileged access to those keys. A wallet session authorizes a disclosure, while the service performs decryption and returns the amount. <Link href="/app">Open ZENO Assets</Link></p></>,
      },
    ],
  },
];
