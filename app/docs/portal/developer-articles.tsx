import Link from "next/link";
import type { Article } from "./types";
import { CodeBlock, DocTable, Flow } from "./elements";

function codeCell(text: string) {
  return <code>{text}</code>;
}

const sessionExample = `import { connectProtocolClient } from "@zenoresearchlab/sdk";

export async function currentWorkspace() {
  const client = await connectProtocolClient();
  return client.session; // address, chainId, expiresAt (Unix milliseconds)
}`;

const authExample = `import type { BaseConnectedEthereumWallet } from "@privy-io/react-auth";
import type { ProtocolNetwork } from "@/lib/protocol/networks";
import { signWorkspaceWallet } from "@/components/wallet/wallet-access";
import { connectProtocolClient } from "@zenoresearchlab/sdk";

// Call from the sign-in button with the selected Privy wallet.
// Supply the same network list as the workspace's server layout.
export async function signIn(
  wallet: BaseConnectedEthereumWallet,
  networks: ProtocolNetwork[],
  selectedChain: number,
  showStatus: (message: string) => void,
) {
  await signWorkspaceWallet(wallet, networks, selectedChain, showStatus);
  return {
    client: await connectProtocolClient(),
    provider: await wallet.getEthereumProvider(),
  };
}`;

const engineExample = `import { connectProtocolClient } from "@zenoresearchlab/sdk";

export async function addInThisTab() {
  const client = await connectProtocolClient();
  const { payloadId } = await client.encrypt(17, 25, "add");
  const execution = await client.execute(payloadId);
  if (execution.status !== "completed") throw new Error(execution.status);
  return client.decrypt(execution); // 42
}`;

const gatewayExample = `import { connectProtocolClient, type EthereumProvider, type Hex } from "@zenoresearchlab/sdk";

export async function routeAddition(
  provider: EthereumProvider,
  review: (messageId: Hex, feeWei: string) => Promise<boolean>,
  save: (messageId: Hex, tx?: Hex) => void,
) {
  const client = await connectProtocolClient();
  const { payloadId } = await client.encrypt(17, 25, "add");
  const prepared = await client.prepareMessage(payloadId, "compute");
  const id = prepared.message.id;
  save(id);
  if (!prepared.transaction || !prepared.feeWei) return client.resume(id);
  if (!(await review(id, prepared.feeWei))) return prepared;
  const tx = await client.signSource(prepared, provider);
  save(id, tx);
  return client.resume(id, tx);
}`;

const trackExample = `import { connectProtocolClient, type Hex } from "@zenoresearchlab/sdk";

export async function checkMessage(id: Hex, submittedTx?: Hex) {
  const client = await connectProtocolClient();
  const { message } = await client.resume(id, submittedTx);
  if (message.status !== "Result available") return { message };
  const { executions } = await client.history();
  const job = executions.find(item => item.id === message.executionId);
  if (!job || job.status !== "completed") return { message };
  return { message, value: await client.decrypt(job) };
}`;

const contractExample = `import { connectProtocolClient } from "@zenoresearchlab/sdk";

export async function readCounter() {
  const client = await connectProtocolClient();
  const { deployments } = await client.contracts();
  const counter = deployments.find(item => item.kind === "EncryptedCounter");
  if (!counter) throw new Error("Deploy a local counter in Console first.");
  return client.inspectContract(counter.address); // encryptedState, evaluator
}`;

const prepareAssetExample = `import { assetClient, type AssetIntent } from "@zenoresearchlab/sdk/assets";

export async function previewAsset(intent: AssetIntent) {
  const state = await assetClient.snapshot();
  if (!state.available) throw new Error(state.reason);
  return assetClient.prepare(state, intent);
}

// In a user action: await previewAsset({ kind: "shield", amount: "1.250001" });
// For Send, pass { kind: "send", recipient: address, amount: "0.25" }.`;

const signAssetExample = `import { assetClient } from "@zenoresearchlab/sdk/assets";
import type { EthereumProvider, Hex, PreparedAsset } from "@zenoresearchlab/sdk";

// Run once per explicit approval or request confirmation in the UI.
export async function submitReviewedStep(
  provider: EthereumProvider,
  prepared: PreparedAsset,
  reviewedAmount: string,
  save: (id: Hex, stage: "approve" | "request", hash: Hex) => void,
) {
  const state = await assetClient.snapshot();
  const { operation, approval, quote } = prepared;
  const reviewed = approval ?? quote;
  if (!reviewed) return assetClient.resume(operation.id);
  const stage = approval ? "approve" : "request";
  const hash = await assetClient.sign(
    provider, state, reviewed, stage, operation, reviewedAmount,
  );
  save(operation.id, stage, hash);
  if (approval) {
    await assetClient.wait(provider, hash);
    return assetClient.quote(operation.id); // present the deposit for review
  }
  return assetClient.resume(operation.id, hash);
}`;

const grantExample = `import { assetClient } from "@zenoresearchlab/sdk/assets";
import type { Address, Hex } from "@zenoresearchlab/sdk";

export async function shareForOneHour(id: Hex, reader: Address) {
  return assetClient.grant(id, reader, "transfer amount", Date.now() + 3_600_000);
}

// Run from the reader's own authenticated session.
export async function readSharedTransfer(id: Hex) {
  return (await assetClient.details(id)).units;
}

// Run from the sender's session when the grant is no longer needed.
export async function withdrawAccess(id: Hex, reader: Address) {
  return assetClient.revoke(id, reader);
}`;

export const developerArticles: Article[] = [
  {
    slug: "developers/quickstart",
    title: "SDK quickstart",
    headline: "Run your first encrypted addition.",
    summary: "Start the workspace, authenticate an EVM wallet and recover the sum of two encrypted inputs in the tab that created them.",
    sections: [
      { id: "start", title: "Start a workspace", body: <>
        <p>Use Node.js 24 and npm in the ZENO checkout. The browser SDK lives in <code>packages/sdk/zeno-sdk</code> and is linked to the app by npm workspaces. It calls the protocol API on the same origin as the signed-in wallet session. The Engine example needs the web server and a supported signing wallet.</p>
        <CodeBlock language="shell" code={"npm ci\nnpm run dev"} />
        <p>Open <code>http://localhost:3000/dashboard</code>, choose a supported network, connect your EVM wallet and sign the displayed message. This signature establishes a session. The arithmetic example requires no transaction or gas.</p>
      </> },
      { id: "connect", title: "Read the wallet session", body: <>
        <p>Import the package in a browser module and call the following function after sign-in. In a Next.js app, a Client Component event handler can do this. An expired session produces HTTP 401. To try the SDK in a plain browser page, follow the example in <code>packages/sdk/zeno-sdk/README.md</code>.</p>
        <CodeBlock code={sessionExample} language="typescript" />
      </> },
      { id: "authenticate", title: "Connect a wallet in your own workspace screen", body: <>
        <p>The existing wallet gate handles this step for <code>/app</code> and <code>/dashboard</code>. When adding a new sign-in control inside the repository, reuse its helper. The server layout supplies the public network array from <code>getProtocolNetworks()</code>. Pass the selected entry’s numeric ID. The helper switches the wallet chain when necessary, requests a single-use SIWE challenge, signs it with <code>personal_sign</code> and checks the resulting account and chain.</p>
        <CodeBlock code={authExample} language="typescript" />
        <p>Keep the EIP-1193 provider with its matching session. A wallet or chain change requires a fresh sign-in. In an authenticated workspace component, <code>useProtocolWallet()</code> exposes the bound provider, active session and <code>switchNetwork(chainId)</code>. Signing requires a connected provider.</p>
      </> },
      { id: "addition", title: "Encrypt, evaluate and decrypt", body: <>
        <CodeBlock code={engineExample} language="typescript" />
        <p>The browser encrypts two integers. The server evaluates the addition on ciphertext and returns an execution record. Decryption fetches the authorized encrypted result and opens it with the original tab’s key. Refreshing the page or clearing the wallet discards that key. On Vercel the inputs and result expire 24 hours after the inputs are registered.</p>
      </> },
    ],
  },
  {
    slug: "developers/sdk",
    title: "SDK workflows",
    headline: "From a prepared request to a confirmed result.",
    summary: "Add post-quantum signatures to a wallet, work with EVM payments and receipts, or use ZENO's confidential asset and computation APIs.",
    sections: [
      { id: "wallet-toolkit", title: "Add post-quantum signatures to your wallet", body: <>
        <p>These modules run independently of a ZENO session. Your project chooses the signature algorithm, defines the message and its signing context, and manages key enrollment and recovery.</p>
        <DocTable headers={["SDK entry point", "Wallet workflow"]} rows={[
          [codeCell("@zenoresearchlab/sdk/quantum/signatures"), "Create a signer or restore it from a wallet-managed seed. Sign and verify detached ML-DSA-65 or SLH-DSA-SHA2-256f signatures over the original bytes with an explicit application context."],
          [codeCell("@zenoresearchlab/sdk/wallet/payments"), "Create or parse an ERC-681 native payment URI with an explicit EVM chain, recipient and integer amount in base units."],
          [codeCell("@zenoresearchlab/sdk/wallet/receipts"), "Inspect an ERC-4337 v0.7 operation by sender, transaction hash and UserOperation hash. Use the canonical EntryPoint or specify a trusted compatible deployment."],
        ]} />
        <p>Verifying a signature authenticates the message against the supplied public key. On-chain spending requires a smart account that enforces the corresponding validation policy.</p>
      </> },
      { id: "route", title: "Submit an encrypted Gateway request", body: <>
        <p>Start the local pair and sign in on chain 31337. Call this function from a user action with their EIP-1193 provider. Implement <code>review</code> to display the message ID and estimated fee, and <code>save</code> to retain the original ID and returned hash in wallet-scoped activity. The wallet shows the transaction before sending.</p>
        <CodeBlock code={gatewayExample} language="typescript" />
        <p>The SDK binds the recipient to the signed-in account and defaults the receiver to the configured destination on 31338. A custom receiver must be the wallet’s verified receiver deployment on that route. The <code>message</code> mode ends at delivery. The <code>compute</code> mode also evaluates the payload and registers the result digest.</p>
      </> },
      { id: "track", title: "Resume the same message", body: <>
        <CodeBlock code={trackExample} language="typescript" />
        <p>Call on a status refresh. Display the returned status, timeline and transaction hashes. Reuse the saved ID after interruption. If the state is <code>Retryable</code>, restore the route and resume. A <code>Failed</code> message is terminal. Recovery of transaction history survives a tab reload, while decrypting the result still requires the session and the original BFV key.</p>
      </> },
      { id: "inspect", title: "Read a deployed counter", body: <>
        <p>Use the Contracts screen on the local destination to deploy and confirm an <code>EncryptedCounter</code> for the current wallet. The SDK can then read its state commitment and evaluator. For a registered <code>CrossChainReceiver</code>, pass a matching wallet-owned message ID as the second argument.</p>
        <CodeBlock code={contractExample} language="typescript" />
      </> },
      { id: "asset-quote", title: "Prepare a mock asset operation", body: <>
        <p>Claim mock USDC in Assets before a first deposit. Select the canonical network for Shield or Unshield. Pass token amounts as decimal strings, with up to six fractional digits. Send requires a different recipient on the same network. Bridge uses the paired local chain. The browser seals a Send or Bridge amount before registration. Shield and Unshield amounts appear in public transaction data.</p>
        <CodeBlock code={prepareAssetExample} language="typescript" />
        <p>Show the operation type, chain, amount, recipient, target, and <code>feeWei</code> from the returned approval or request. Retain the operation ID as soon as preparation succeeds. When reopening the preview, request a fresh quote for that ID.</p>
      </> },
      { id: "asset-sign", title: "Sign and track each asset step", body: <>
        <CodeBlock code={signAssetExample} language="typescript" />
        <p>A Shield can require two wallet confirmations. The token approval grants the exact reviewed allowance. Its receipt unlocks a fresh deposit quote. Pass the source <em>request</em> hash when calling <code>resume</code>. Later refreshes use the same ID. A confirmed source transaction can still be pending settlement or in transit. Manual Robinhood settlements require a second review by the configured operator.</p>
      </> },
      { id: "reader", title: "Grant access to one completed transfer", body: <>
        <p>Choose a completed Send or Bridge from the sender’s activity. Share its operation ID with the selected reader, who must sign in before opening the amount. Each function below represents a separate user action. The returned amount uses six-decimal integer base units.</p>
        <CodeBlock code={grantExample} language="typescript" />
        <p>The sender can revoke future third-party reads. A participant’s own access and any information a reader already obtained survive revocation. To read just the active wallet’s current confidential balance, call <code>assetClient.reveal()</code>.</p>
      </> },
    ],
  },
  {
    slug: "developers/api-reference",
    title: "API reference",
    headline: "Browser methods and authenticated routes.",
    summary: "Method signatures, return values and access requirements for Engine, Gateway, Contracts and Assets integrations in the ZENO workspace.",
    sections: [
      { id: "conventions", title: "Calling conventions", body: <>
        <p>Import <code>connectProtocolClient</code> from <code>@zenoresearchlab/sdk</code>. It takes no arguments and returns a promise for the client object. The <code>session</code> property contains the authenticated address, numeric chain ID and expiry in Unix milliseconds. The <code>assets</code> property is the same object exported as <code>assetClient</code> from <code>@zenoresearchlab/sdk/assets</code>.</p>
        <p>Each method table lists the value inside the returned promise. <code>Address</code> denotes an EVM address and <code>Hex</code> a 0x-prefixed value. A <code>TransactionQuote</code> contains a wallet transaction and an estimated fee in wei as a decimal string. The <code>EthereumProvider</code> argument is the active EIP-1193 signer. The SDK expects a signed-in browser on the workspace origin and exposes HTTP errors as rejected promises.</p>
      </> },
      { id: "engine-methods", title: "Engine methods", body: <>
        <p>Available with any supported signed-in chain. Standalone execution uses the browser and server, so it can run without a deployed EVM route.</p>
        <DocTable headers={["Call on client", "Resolved value", "Inputs and failure conditions"]} rows={[
          [codeCell("encrypt(a: number, b: number, operation: EngineOperation)"), codeCell("{ payloadId: string, commitment: string }"), "Uses integers 0–255 and add, subtract or multiply. Invalid inputs or unrecognized encryption contexts fail. Both ciphertexts are registered for the current account."],
          [codeCell("execute(payloadId: string)"), codeCell("EngineExecution"), "Evaluates the registered pair. Use an owned payload ID. Inspect status and outputDigest before attempting disclosure."],
          [codeCell("history()"), codeCell("EngineHistory"), "Lists the current account’s executions and ciphertext metadata. A missing or expired session prevents access."],
          [codeCell("decrypt(execution: EngineExecution)"), codeCell("number"), "Opens an authorized completed result in memory. A missing tab key, mismatched key ID or unavailable ciphertext prevents disclosure."],
        ]} />
        <p><code>EngineExecution</code> includes its ID, payload and key IDs, input references, operation, status, output reference and digest, optional linked message ID, duration and timestamp. Its statuses are <code>evaluating</code>, <code>completed</code> and <code>failed</code>. <code>EngineHistory</code> contains <code>executions</code> and <code>ciphertexts</code>.</p>
      </> },
      { id: "gateway-methods", title: "Gateway and contract methods", body: <>
        <p>Gateway preparation and transaction signing use local source 31337 and destination 31338. Wallet-scoped history and deployment listings can be read with a valid session even when the local pair is unavailable. A contract inspection requires an active verified local route.</p>
        <DocTable headers={["Call on client", "Resolved value", "Inputs and failure conditions"]} rows={[
          [codeCell("gateway()"), codeCell("GatewaySnapshot"), "Read available, reason, route, supported network labels, account messages and disclosure records. Check available before preparing."],
          [codeCell("prepareMessage(payloadId: string, mode?: \"compute\" | \"message\", customReceiver?: Address)"), codeCell("GatewayResponse"), "Defaults to compute and the configured destination receiver. Requires the payload owner on the local source. A different route, unsupported receiver or conflicting use of the payload fails."],
          [codeCell("signSource(prepared: GatewayResponse, provider: EthereumProvider)"), codeCell("Hex"), "Returns an existing source hash when already submitted, otherwise requests wallet approval. Rejected signature, wrong account or network, or an unexpected transaction target prevents submission."],
          [codeCell("resume(id: string, submittedTx?: Hex)"), codeCell("GatewayResponse"), "Reconciles one owned message; supply its source hash after signing. Read message.status and message.error. Concurrent checks can encounter an active request lock."],
          [codeCell("contracts()"), codeCell("{ deployments: Deployment[] }"), "Returns this account’s recorded local contracts. Each record includes address, owner, chainId, template kind, deployment hash and creation time."],
          [codeCell("inspectContract(address: Address, parameter?: string)"), codeCell("Record<string, unknown>"), "Pass a recorded counter address, or a recorded receiver address and a matching message ID. Inspects verified runtime code. Unknown deployments and unmatched receiver IDs fail."],
        ]} />
        <p><code>GatewayResponse</code> is the internal return shape used by the module. It contains a <code>message</code> and optional <code>transaction</code> and <code>feeWei</code>. A message holds its ID, route, owner, recipient, commitment, lifecycle status, and source, destination and result references as they become available. Pass the returned object directly into <code>signSource</code>.</p>
      </> },
      { id: "asset-methods", title: "Asset preparation, signing and recovery", body: <>
        <p>Call these methods on <code>client.assets</code> or the <code>assetClient</code> export. A configured Robinhood installation (4663 or 46630) supports independent Shield, Send and Unshield operations. The local pair additionally supports Bridge. All values are for six-decimal mock USDC. A submitted request and a completed settlement are separate events.</p>
        <DocTable headers={["Call on assets", "Resolved value", "Inputs and failure conditions"]} rows={[
          [codeCell("snapshot(options?: { signal?: AbortSignal, includeBalanceRef?: boolean })"), codeCell("AssetSnapshot"), "Read the signed-in wallet’s deployment, public balance, allowance, activity, admission rules and custody accounting. Set includeBalanceRef to check whether a previously disclosed balance is still current. An unavailable deployment returns available=false with a reason."],
          [codeCell("prepare(state: AssetSnapshot, intent: AssetIntent)"), codeCell("PreparedAsset"), "intent contains kind, a positive decimal amount string and optional recipient. Shield/Unshield use the owner on the canonical chain. Supply a distinct Send recipient. The SDK enforces network, decimal precision, deployment limit and active admission rules."],
          [codeCell("quote(id: Hex)"), codeCell("PreparedAsset"), "Refresh an owner’s unsigned operation on its originating network. Insufficient public tokens, custody or admission limits, and unavailable gas estimation can prevent a quote."],
          [codeCell("faucet()"), codeCell("TransactionQuote"), "Quotes the mock-token claim on the canonical chain. The faucet can be claimed once per wallet per deployment. Pay gas separately."],
          [codeCell('sign(provider: EthereumProvider, state: AssetSnapshot, quote: TransactionQuote, stage: "faucet" | "approve" | "request" | "cancel", op?: AssetOperation, reviewedAmount?: string)'), codeCell("Hex"), "Supply the operation for every stage except faucet. Approvals and public custody requests require the original displayed amount. Address, chain or calldata mismatches and wallet rejection fail."],
          [codeCell("wait(provider: EthereumProvider, hash: Hex)"), codeCell("void"), "Wait for a successful receipt on the connected chain. A reverted transaction or a roughly 30-second polling timeout raises an error. A wallet receipt can precede L2 finality."],
          [codeCell("resume(id: Hex, submittedTx?: Hex)"), codeCell("AssetOperation"), "Reconcile the original request using its source transaction hash if available. Participants can retry eligible interrupted settlement. Insufficient confidential funds, missing evidence or service outages can leave a failed or pending operation."],
          [codeCell("cancel(id: Hex)"), codeCell("TransactionQuote"), "Returns the owner’s cancellation transaction on the source chain. Review and sign it. A successful cancellation refunds an uncredited deposit; a settled source debit is final."],
          [codeCell("operatorQuote(id: Hex)"), codeCell("{ quote: TransactionQuote, operation: AssetOperation }"), "Manual Robinhood operator mode only. Requires the pinned operator wallet, an eligible finalized source request and sufficient settlement gas budget."],
          [codeCell("signSettlement(provider: EthereumProvider, state: AssetSnapshot, quote: TransactionQuote, operation: AssetOperation)"), codeCell("Hex"), "For the authenticated Robinhood operator. Checks the vault, calldata, chain, fee and pending-state simulation before prompting. Refresh the quote when commitments or fees change."],
        ]} />
        <p><code>PreparedAsset</code> contains <code>operation</code>, nullable <code>approval</code> and nullable <code>quote</code>. An asset operation records its participants, networks, timestamps and separate source, settlement and destination hashes. Status values are <code>awaiting wallet</code>, <code>pending</code>, <code>in transit</code>, <code>completed</code>, <code>failed</code> and <code>cancelled</code>.</p>
      </> },
      { id: "asset-reads", title: "Disclosure and local helpers", body: <>
        <DocTable headers={["Call", "Resolved value", "Authority and scope"]} rows={[
          [codeCell("assets.reveal()"), codeCell("{ units: string, balanceRef: Hex, deployment: Hex }"), "Returns the wallet’s confidential balance in base units and identifies the balance reference and deployment used for this read. The application logs each successful disclosure."],
          [codeCell("assets.details(id: Hex)"), codeCell("{ units: string }"), "For public custody operations the API limits this view to the owner. For Send/Bridge, the owner can inspect the request. After completion the recipient or an unexpired authorized reader can inspect that transfer amount."],
          [codeCell("assets.grant(id: Hex, reader: Address, purpose: string, expiresAt: number)"), codeCell("{ ok: true }"), "The sender of a completed Send/Bridge grants another wallet access. Use the exact purpose “transfer amount” and a future expiry within 30 days, in Unix milliseconds."],
          [codeCell("assets.revoke(id: Hex, reader: Address)"), codeCell("{ ok: true }"), "The original sender removes the specified third-party grant for this operation. The key service enforces the change on subsequent reads."],
        ]} />
        <p>Three synchronous exports from <code>@zenoresearchlab/sdk/assets</code> work with local data and require no network requests.</p>
        <DocTable headers={["Helper and return type", "Behavior"]} rows={[
          [codeCell("assetUnits(value: string): bigint"), "Convert a positive decimal string with at most six fractional digits into integer base units. Malformed input, zero or excess precision throws. Operation and deployment caps are checked during preparation."],
          [codeCell("canCancelAssetRequest(state: AssetSnapshot | null, op: AssetOperation): boolean"), "Checks the owner, deployment, source chain, source hash and unsettled status. A pending owner refund can remain available when new operations are paused."],
          [codeCell("isSettlementOperator(state: AssetSnapshot | null): boolean"), "Checks snapshot availability and whether the active Robinhood account matches the wallet-mode settlement operator. The server verifies authorization separately."],
        ]} />
      </> },
      { id: "http", title: "HTTP endpoints and errors", body: <>
        <p>Use same-origin JSON requests. The browser carries the HttpOnly, SameSite=Strict session cookie. HTTPS origins set its Secure flag. Challenge and verify are the unauthenticated entry points. The challenge expires after five minutes, can be consumed once and is bound to the site, address and selected chain. A successful signature establishes an eight-hour session.</p>
        <DocTable headers={["Route", "Request and response"]} rows={[
          [codeCell("/api/auth/challenge · POST"), "Send {address, chainId}. Receive {message} and a challenge cookie."],
          [codeCell("/api/auth/verify · POST"), "Send {signature} from personal_sign on the issued message. Receive {session} and the session cookie."],
          [codeCell("/api/auth/session · GET"), "Returns {session} for the current cookie, or HTTP 401 with session=null."],
          [codeCell("/api/auth/logout · POST"), "Supply the current session as {expected} when closing a particular session. Returns {signedOut: true}."],
          [codeCell("/api/protocol/engine/payload · POST"), "Register the browser-generated encrypted pair: payloadId, recipient, contextId, keyId, operation and two serialized inputs. Returns payloadId and commitment."],
          [codeCell("/api/protocol/engine/execute · POST"), "Send {payloadId} to evaluate an owned payload. Returns an EngineExecution."],
          [codeCell("/api/protocol/engine · GET"), "Read EngineHistory; query ?execution=<id> for the owner’s single execution."],
          [codeCell("/api/protocol/engine/result/[id] · GET"), "Read the authorized result with keyId and base64 ciphertext. The original key decrypts it in the browser."],
          [codeCell("/api/protocol/gateway · GET / POST"), "GET returns GatewaySnapshot. POST dispatches prepare or resume with the verified route or existing message ID."],
          [codeCell("/api/protocol/contracts · GET / POST"), "GET returns wallet deployments and route availability. The SDK uses POST inspect. The Console additionally uses template-specific deployment, confirmation, addition and evaluator-rotation actions."],
          [codeCell("/api/protocol/assets · GET / POST"), "GET returns the wallet’s snapshot. POST dispatches prepare, quote, resume, faucet, cancel, operatorQuote, reveal, details, grant, revoke and context. The signing, amount sealing and receipt-wait methods execute in the browser."],
          [codeCell("/api/protocol/overview · GET"), "Returns the signed-in wallet’s Console overview, recent protocol activity and network information."],
        ]} />
        <p>Handle rejected promises and returned operation statuses separately. HTTP 401 requires a new sign-in. An untrusted origin can return 403. Invalid input or an unavailable route may return 400. Engine body limits can produce 413 or 415. HTTP 429 requires delaying retries. A 503 indicates an unavailable service. After a wallet timeout, retain the original request ID and reconcile the hash before asking for another signature.</p>
      </> },
    ],
  },
  {
    slug: "developers/local-development",
    title: "Local development",
    headline: "Run a verified two-chain workspace.",
    summary: "Start two disposable Anvil chains, the Next.js application and the asset relay. Exercise wallet-signed transactions with faucet tokens and local ETH.",
    sections: [
      { id: "processes", title: "Start the local services", body: <>
        <p>Use Node.js 24 with native SQLite, npm and Foundry’s Anvil. Start from the repository root with dependencies installed via <code>npm ci</code>. The checkout includes the compiled contract artifacts. Open a separate terminal for each long-running process.</p>
        <CodeBlock language="shell" code={"# Terminal 1: disposable local chains and contracts\nnpm run gateway:local"} />
        <CodeBlock language="shell" code={"# Terminal 2: the workspace\nZENO_LOCAL_CHAINS=1 ZENO_ASSET_NETWORK=local npm run dev"} />
        <CodeBlock language="shell" code={"# Terminal 3: continue asset settlement after a browser closes\nZENO_LOCAL_CHAINS=1 ZENO_ASSET_NETWORK=local npm run assets:relay"} />
        <p>The bootstrap deploys the source Gateway, receiver, six-decimal mock token and paired asset endpoints. It writes their identities and receipts to <code>.zeno/local-route.json</code>. The application verifies that manifest against the running chains. A previous local route missing the asset endpoints can use <code>ZENO_LOCAL_CHAINS=1 npm run assets:attach</code> while its original nodes are running.</p>
      </> },
      { id: "networks", title: "Configure the wallet and network", body: <>
        <DocTable headers={["Local role", "Chain ID", "Default RPC", "Use"]} rows={[
          ["Canonical / source", codeCell("31337"), codeCell("http://127.0.0.1:8545"), "Claim faucet tokens, hold collateral, sign Gateway messages and redeem mock USDC."],
          ["Satellite / destination", codeCell("31338"), codeCell("http://127.0.0.1:8546"), "Receive Gateway messages, deploy Console templates, receive or return local bridged balances."],
        ]} />
        <p>In <code>/dashboard</code> select Local source and sign in again when switching chains. Use ETH as the native currency with 18 decimals. Set <code>ZENO_LOCAL_SOURCE_PORT</code> and <code>ZENO_LOCAL_DESTINATION_PORT</code> consistently across processes when choosing different ports. Keep both RPCs on loopback because the local operator uses an unlocked Anvil account.</p>
        <p>For gas, assign a disposable local ETH balance to your public wallet address. The following shell reads the address interactively. It affects only the source Anvil node. Repeat on port 8546 if your wallet will sign there. The mock USDC faucet supplies tokens separately.</p>
        <CodeBlock language="shell" code={'read -r WALLET_ADDRESS\ncast rpc --rpc-url http://127.0.0.1:8545 anvil_setBalance "$WALLET_ADDRESS" 0xde0b6b3a7640000'} />
      </> },
      { id: "verify", title: "Verify the route and exercise it", body: <>
        <Flow label="Local workspace verification" steps={[
          { title: "Check the route", detail: "Open Console → Gateway on Local source. Confirm the route reports 31337 → 31338. The SDK exposes the same result through gateway()." },
          { title: "Confirm a computation", detail: "Send an encrypted addition to your own wallet. Inspect source and destination receipts, then decrypt the registered result in the original tab." },
          { title: "Check asset settlement", detail: "Open Assets, claim mock USDC and Shield a small amount. Inspect Activity, bridge to the other chain, return to the canonical chain and redeem." },
        ]} />
        <p>Run the repository’s checks with the local tools installed. The asset and Gateway suites start their own disposable nodes. <code>test:robinhood</code> exercises the public-chain profiles against disposable fixtures. These suites do not require funded public wallets.</p>
        <CodeBlock language="shell" code={"npm test\nnpm run test:assets\nnpm run test:gateway\nnpm run test:robinhood\nnpm run lint\nnpm run build"} />
      </> },
      { id: "state", title: "Preserve deployment and key identity", body: <>
        <p>The default SQLite database is <code>.zeno/protocol.sqlite</code> and the asset key service keeps its local key material in <code>.zeno/asset-keys</code>. The web server and relay must share a consistent database, manifest, key directory and chain configuration. For recovery, preserve those together with both EVM states. Recreating the chains starts a different deployment, even if the contract addresses repeat.</p>
        <p>When verification fails, check that the original nodes still run, both ports and the manifest match, and the wallet signed the expected chain. For a pending operation, resume its original ID in Activity. An unsettled Shield owner can review cancellation on the source chain. An outbound debit already committed to the bridge must complete its destination credit.</p>
      </> },
      { id: "testnet", title: "Use a configured Robinhood testnet installation", body: <>
        <p>On the hosted App, select Robinhood Testnet, sign in and check the deployment in <Link href="/docs/status">Status</Link>. The Vercel trial keeps its encrypted asset records in Redis and reconciles pending operations as the operator opens Activity. Each settlement requires an operator wallet signature. <a href="https://github.com/zenoresearchlab/zeno/blob/main/docs/robinhood-deployment.md#run-the-testnet-trial-on-vercel-and-upstash">Vercel and Upstash setup</a></p>
        <p>To switch to the separate wallet-mode testnet profile, use <code>npm run dev:testnet</code> and <code>npm run assets:relay:testnet</code> in different terminals. A verified installation on 46630, funded test wallets and a funded settlement operator are prerequisites for completing mock-asset transactions. The operator reviews pending settlements in Activity. The public asset profiles support single-chain operations. Gateway messaging and the asset bridge require the local pair.</p>
      </> },
    ],
  },
];
