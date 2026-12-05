import Link from "next/link";
import { Suspense } from "react";
import { Icon } from "@/components/dashboard/ui";
import { networks } from "@/lib/dashboard/network";
import { assetChainProfile } from "@/lib/assets/domain";
import { DocTable } from "./elements";
import type { Article } from "./types";
import styles from "../documentation.module.css";
import { topicBookmarks } from "./legacy";
import { DeploymentChecks } from "../status/deployment-checks";

export const introduction: Article = {
  slug: "", title: "Introduction", headline: "Confidentiality without boundaries.",
  summary: "ZENO is building cryptographic infrastructure for confidential communication and encrypted computation across blockchain networks.",
  sections: [
    { id: "overview", title: "Omnichain Confidentiality", body: <>
      <p>A financial application may need another network to settle a transaction without publishing every balance involved. ZENO’s Confidential Interoperability Protocol brings together authenticated messaging, computation on encrypted values and programmable access to results. We call this Omnichain Confidentiality.</p>
      <blockquote>Connect everything. Reveal only what&apos;s necessary.</blockquote>
      <dl className={styles.principles}>
        <div><dt><Icon name="network"/>Connect</dt><dd>Authenticate a message and coordinate execution across supported networks. The working cross-chain route connects two local EVMs.</dd></div>
        <div><dt><Icon name="engine"/>Compute</dt><dd>Evaluate supported integer operations on ciphertext. The developer Engine lets the originating browser decrypt the answer.</dd></div>
        <div><dt><Icon name="proofs"/>Protect</dt><dd>Control who can open a financial record. Asset disclosure uses a trusted key service. Stronger key custody and quantum resilience are research objectives.</dd></div>
      </dl>
    </> },
    { id: "workspaces", title: "One protocol, two workspaces", body: <>
      <p><strong>ZENO Protocol</strong> is the infrastructure. <strong>ZENO Assets</strong>, its flagship application for Confidential Omnichain Assets, combines mock-token custody, an encrypted balance ledger and selective disclosure. <strong>ZENO Console</strong> exposes tools for developers. The <strong>ZENO SDK</strong> connects application code to these services.</p>
      <p>Our design principle is interoperability without sacrificing confidentiality. The architecture draws inspiration from LayerZero’s cross-chain messaging and Zama’s approach to encrypted computation. ZENO’s implementation uses its own local operator relay and Microsoft SEAL.</p>
      <ul><li><Link href="/docs/protocol/architecture">Follow the four protocol components</Link></li><li><Link href="/docs/assets">Trace a confidential asset transfer</Link></li><li><Link href="/docs/cryptography">Explore the cryptographic foundations</Link></li><li><Link href="/docs/security">Understand the security model</Link></li></ul>
    </> },
    { id: "development-status", title: "What you can use today", body: <>
      <p>Sign in with a supported wallet on Robinhood Testnet or Mainnet. In Console, use the Engine to add two encrypted numbers and open the sum in the same browser tab. The calculation runs entirely off-chain.</p>
      <p>In ZENO Assets, choose Testnet to check whether mock USDC is available to your wallet. An active installation supports Shield, confidential transfers, Unshield and selective disclosure on that chain. The bridge runs on the two local development chains.</p>
      <p><Link href="/dashboard/engine">Try encrypted computation</Link> · <Link href="/app">Open ZENO Assets</Link> · <Link href="/docs/status">Check deployment status</Link></p>
    </> },
    { id: "further-reading", title: "Research direction", body: <>
      <p>Confidential value across networks, built with quantum resilience in mind. The roadmap connects public message verification, distributed keys and post-quantum authentication to the financial operations they would need to protect.</p>
      <p><Link href="/docs/research">Read the protocol roadmap</Link></p>
      <h3>Topic index</h3><ul className={styles.topicIndex}>{topicBookmarks.map(([id, label, href]) =>
        <li key={id}><Link href={href} id={id}>{label}</Link></li>)}</ul>
    </> },
  ],
};

export const statusArticle: Article = {
  slug: "status", title: "Implementation status", headline: "What ZENO supports today.",
  summary: "Check wallet sign-in, Robinhood Testnet mock USDC and the Robinhood Mainnet USDG vault. Each service has its own deployment requirements.",
  sections: [
    { id: "public-app", title: "Public App access", body: <>
      <p>Open the App, choose Robinhood Testnet or Mainnet and sign the one-time message in your wallet. Signing in uses no gas and requires no token balance. App, Console and the browser SDK use the resulting session.</p>
      <Suspense fallback={<p>Checking this deployment…</p>}><DeploymentChecks/></Suspense>
      <p><a href="/api/status">View public deployment checks (JSON)</a> · <Link href="/app">Sign in to ZENO App</Link> · <Link href="/dashboard/engine">Try encrypted computation</Link></p>
    </> },
    { id: "capabilities", title: "Capability matrix", body: <>
      <DocTable headers={["Capability", "Status", "Scope and prerequisites"]} rows={[
        ["Wallet authentication", "Implemented", "Public App and Console on Robinhood Testnet and Mainnet. The server verifies a signed challenge bound to the site, wallet and chain."],
        [<Link key="standalone-engine" href="/dashboard/engine">Standalone encrypted arithmetic</Link>, "Implemented", "A signed-in wallet can add, subtract or multiply two browser-encrypted integers off-chain. The original tab decrypts the result. On Vercel the inputs and result expire 24 hours after the inputs are registered."],
        ["Shield & Unshield", "Experimental", "Single-chain settlement on a verified Robinhood mock USDC installation. The vault needs backing and the operator must settle the request. Deposit and withdrawal amounts are public."],
        ["Confidential transfer", "Experimental", "Send mock USDC between wallets on the same verified installation. The key service can read the amount and the operator commits the balance update."],
        ["Balance disclosure", "Implemented", "The signed-in owner requests their balance in the selected deployment. Release uses the shared asset key and is logged."],
        ["Transfer disclosure permissions", "Implemented", "Participants can read an eligible transfer. Its sender can grant scoped, expiring read access to another wallet and revoke future access."],
        ["Confidential Bridge", "Local Only", "31337 ↔ 31338. Requires verified endpoints, live RPCs, an active relay and the shared KMS. Redemption occurs on the canonical chain."],
        ["Cross-chain messaging", "Local Only", "31337 → 31338. The source wallet pays gas and the designated relay delivers. A result can be registered for a computation request."],
        ["Smart contract templates", "Local Only", "The encrypted counter and cross-chain receiver are deployable from Console on the local destination. Other catalog entries are design examples."],
        ["TypeScript SDK", "Implemented", "The @zenoresearchlab/sdk workspace package supports same-origin wallet sessions and can be installed from a local tarball."],
        ["Robinhood mock asset trial", "Testnet", "Same-chain profile on 46630. Requires a finalized, verified installation, configured settlement and admission under its wallet policy."],
        ["Robinhood mock asset trial", "Restricted Deployment", "Same-chain mainnet profile on 4663. Requires an admitted wallet, functioning operator and verified mock vault. Gas costs real ETH."],
        ["Native USDG custody", "Release candidate", "Shield, transfer and Unshield have been exercised with test tokens. Public USDG deposits require production proof parameters, a verified mainnet vault and open deposit admission."],
        ["Public confidential bridge", "Unavailable", "Neither Robinhood vault has a remote peer. A read-only transport preflight cannot authorize a ZENO message or mint a credit."],
        ["Post-quantum authentication", "Planned", "ML-DSA authentication and hybrid channels are research. Wallet and operator signatures remain classical."],
        ["Distributed key management", "Planned", "Threshold decryption, independent key holders and production rotation procedures remain research."],
        ["Confidential Swap", "Planned", "No executable swap or second registered financial asset. Atomic settlement, pricing, slippage enforcement and backing are open engineering work."],
      ]} />
    </> },
    { id: "availability", title: "How to read availability", body: <>
      <p><strong>Implemented</strong> identifies a concrete code path. <strong>Experimental</strong> identifies a working feature with material engineering or trust limits. <strong>Release candidate</strong> describes a tested implementation awaiting production release verification. <strong>Local Only</strong>, <strong>Testnet</strong> and <strong>Restricted Deployment</strong> specify where a supported path can operate. <strong>Planned</strong> identifies a design objective. <strong>Unavailable</strong> identifies a route or operation a caller cannot use.</p>
      <p>The App evaluates availability for the selected wallet, chain, operator and deployment. Its runtime label “Available” on a restricted mainnet mock installation describes access to that installation. A test token issued on mainnet still has mock balances and real gas costs. For active addresses consult the verified installation in the App.</p>
      <p><Link href="/docs/deployments">Network and deployment evidence</Link> · <Link href="/app">Open ZENO Assets</Link></p>
    </> },
  ],
};

const localSource = assetChainProfile(31337)!;
const localDestination = assetChainProfile(31338)!;

export const deploymentArticle: Article = {
  slug: "deployments", title: "Networks & deployments", headline: "Networks and deployments.",
  summary: "A configured RPC identifies a network. A verified installation also binds a particular set of contracts, an operator and a deployment receipt to that network.",
  sections: [
    { id: "networks", title: "Network reference", body: <>
      <DocTable headers={["Network", "EVM chain ID", "Default wallet RPC", "Explorer"]} rows={[
        ...Object.values(networks).map(n => [n.name, n.id, <code key={n.id}>{n.rpc}</code>, <a key={n.id} href={n.explorer}>{n.name} explorer</a>]),
        ["Local source", localSource.chain, <code key="s">http://127.0.0.1:8545</code>, "Local node receipts"],
        ["Local destination", localDestination.chain, <code key="d">http://127.0.0.1:8546</code>, "Local node receipts"],
      ]}/>
      <p>Local ports can be configured together with the development nodes. The Robinhood wallet RPCs above come from this repository. A server installation also needs an RPC that serves finalized blocks and the historical reads needed for verification. ETH is the gas currency on both Robinhood networks. Test ETH is used on 46630.</p>
      <p><a href="https://docs.robinhood.com/chain/connecting/">Official Robinhood chain IDs, endpoints and explorers</a></p>
    </> },
    { id: "operations", title: "Operations by installation", body: <>
      <DocTable headers={["Network profile", "Operations after activation", "Operator and route"]} rows={[
        ["Robinhood Testnet · 46630", "Claim mock USDC, approve, Shield, send, disclose and Unshield on one chain.", "The Vercel trial uses a verified deployment and a Redis-backed encrypted ledger. Each participant signs requests. The funded operator signs settlement in Activity. Check Status for the installation and wallet admission policy."],
        ["Robinhood Mainnet · 4663", "A separate mock USDC and canonical vault with the same single-chain operations. No bridge. Transactions spend real ETH.", "Restricted mainnet profile, admitted wallet, verified installation, configured operator, persistent KMS and gas budget."],
        ["Local source · 31337", "Canonical mock USDC. Faucet, approve, Shield, transfer, Unshield, disclose and bridge to 31338.", "Local operator, verified route, ledger and KMS. The separate Gateway can originate messages here."],
        ["Local destination · 31338", "Satellite confidential balances. Receive, transfer, disclose and bridge to 31337. Return to the canonical chain for redemption.", "Same local asset deployment and relay. Destination for routed computation and Console contract templates."],
      ]}/>
      <p>Each Robinhood installation issues its own mock token. It has no Circle issuance or redemption rights. Changing networks also changes the asset ledger. The direct Engine evaluates off-chain and uses a separate browser key.</p>
    </> },
    { id: "installation-evidence", title: "Version, receipts and addresses", body: <>
      <p>The local manifest records the two endpoints, chain IDs, creation transactions and optional asset attachments. The local request domains are version 1. The Robinhood installer uses a version 1 manifest per network. These identifiers describe message or manifest formats. Neither is a release certification.</p>
      <p>The public status endpoint reports what the running service can verify about this deployment. In Assets, select a network to see the verified contracts and the actions available to your wallet.</p>
      <p>For an active public install, the service checks chain and genesis identity, the finalized creation receipt and its event, bytecode and contract wiring, token decimals, operator, custody ceiling and empty remote peer. Use the selected installation’s token and vault in Assets and follow finalized settlement hashes in Activity. Reserve checks bind observations to a particular block. A funded signer, an estimate or a working explorer alone establishes no custody.</p>
      <p><a href="/api/status">View public deployment checks (JSON)</a> · <Link href="/docs/developers/contracts">Contract verification and interfaces</Link> · <Link href="/docs/security">Custody and operator assumptions</Link></p>
    </> },
    { id: "zen-token", title: "ZEN token on Robinhood Mainnet", body: <>
      <p>The homepage identifies the Zeno token (ZEN) on chain 4663. Holding ZEN is optional for wallet sign-in. Robinhood charges transaction fees in ETH. The Testnet Shield flow accepts its installation’s mock USDC, and the native USDG vault is designed to accept Paxos USDG.</p>
      <p><Link href="/#hero-title">Find the ZEN contract and explorer link on the homepage</Link></p>
    </> },
    { id: "native-usdg", title: "Native USDG release candidate", body: <>
      <p>USDG is the first real-value asset targeted for a single-chain ZENO vault on Robinhood Mainnet. Paxos publishes its token proxy at <code>0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168</code>. This address belongs to the issuer’s ERC-20. The USDG workspace displays the separate deposit vault once it verifies the release.</p>
      <p>In the USDG workspace, a wallet can request a deposit, refund an unsettled deposit, submit a Shield or Unshield proof, or authorize a confidential transfer. Each holder runs the companion locally and saves a recovery file before signing. For a transfer, the recipient approves the exact balance update and the sender submits both proofs. Deposits and withdrawals reveal their amounts onchain.</p>
      <p>The two-wallet flow runs against a test token on an isolated EVM. Public transactions require reviewed ceremony parameters and a verified mainnet installation. The App checks the release before asking a wallet to sign.</p>
      <p><Link href="/app/usdg">Open the USDG vault</Link> · <a href="https://github.com/zenoresearchlab/zeno/blob/main/docs/usdg-holder.md">Holder commands and recovery</a></p>
      <p><a href="https://docs.paxos.com/guides/stablecoin/usdg/mainnet">Paxos mainnet token directory</a> · <a href="https://docs.robinhood.com/chain/contracts/">Robinhood token registry</a></p>
    </> },
    { id: "public-interoperability", title: "Public transport research", body: <>
      <p>The repository has a read-only LayerZero preflight for Robinhood Testnet and Ethereum Sepolia. It inspects provider endpoints and direction-specific library settings. Sepolia is a preflight target only. Public cross-chain execution also needs deployed ZENO peers, authenticated delivery, finality rules, replay protection and reconciled backing before either side may credit an asset.</p>
      <p><a href="https://docs.layerzero.network/v2/deployments/deployed-contracts">LayerZero deployment reference</a> · <Link href="/docs/protocol/gateway">Current Gateway route</Link></p>
    </> },
  ],
};

export const researchArticle: Article = {
  slug: "research", title: "Protocol roadmap", headline: "Research and protocol roadmap.",
  summary: "ZENO’s long-term objective is confidential value across networks, built with quantum resilience in mind. Each phase has a different engineering and verification boundary.",
  sections: [
    { id: "roadmap", title: "Five development phases", body: <DocTable headers={["Phase", "Current evidence", "Next milestone"]} rows={[
      ["01 · Encrypted Computation", "Experimental browser encryption, server-side BFV evaluation, result retrieval and the browser SDK work for a bounded two-input workload.", "Review the dependency, parameter choices, arithmetic limits and compatibility of stored ciphertexts before widening the workload."],
      ["02 · Confidential Assets", "Operator-assisted Shield, transfers, Unshield, encrypted balance updates and scoped disclosure operate on verified mock installations.", "Version state-transition evidence, independently reconcile confidential supply and rehearse key recovery."],
      ["03 · Public Confidential Interoperability", "Local messaging and a two-chain mock asset lifecycle exist. Public provider configuration has a read-only preflight.", "Authenticate ZENO peers on public testnets, validate finality and retries, track assets in transit and demonstrate end-to-end backing under failure."],
      ["04 · Quantum Resilience", "The primitive inventory and migration questions are documented. Current signatures and admission remain classical.", "Evaluate hybrid key establishment and authentication, bind algorithm and key epochs, and test distributed key management."],
      ["05 · Confidential Finance Infrastructure", "Design stage. The application supports one mock asset profile. The SDK uses the workspace wallet session.", "Register additional compatible assets, support authentication for third-party applications, review real-value custody and develop atomic confidential swaps before external finance integrations."],
    ]}/> },
    { id: "verification", title: "Evidence for encrypted execution", body: <p>A digest identifies ciphertext bytes. A proposed signed receipt would identify the operator endorsing a result. Independent verification would require recomputation or a proof for a specified statement, including the accepted inputs, operation and state transition. The current local receiver trusts the operator. <Link href="/docs/security">Read the execution verification model</Link>.</p> },
    { id: "distributed-keys", title: "Distributed key management", body: <p>Today a trusted KMS opens asset values for admission, refresh and disclosure. Threshold decryption would require independent custodians, a defined quorum, authorized share release, recovery after participant loss and a migration path for existing ciphertexts. <Link href="/docs/cryptography/key-management">Current key lifecycle</Link> · <Link href="/docs/cryptography/post-quantum">Quantum resilience research</Link>.</p> },
    { id: "educational-workspaces", title: "Educational workspaces", body: <>
      <p>These signed-in workspaces illustrate what a policy or financial workflow looks like. Use <Link href="/dashboard/engine">Console Engine</Link> for real BFV evaluation and <Link href="/app">ZENO Assets</Link> for verified mock-token settlement.</p>
      <DocTable headers={["Workspace", "What the example actually does"]} rows={[
        [<Link key="ai" href="/app/ai">Text classifier / Private AI</Link>, "Trains a browser-local text classifier on examples and predicts a category from plaintext. Encrypted inference is conceptual."],
        [<Link key="compute" href="/app/compute">Computation simulator</Link>, "Evaluates example arithmetic and comparisons in the browser. A simulated job and its backend label do not establish execution by SEAL."],
        [<Link key="policy" href="/app/engine">Policy editor</Link>, "Builds example reader and operation policies in the workspace. Saving a policy does not install access control on a vault."],
        [<Link key="proof" href="/app/proofs">Proof simulation</Link>, "Evaluates an example threshold claim and exports a checksummed artifact. A matching checksum establishes neither a zero-knowledge proof nor its creator."],
        [<Link key="receipts" href="/app/receipts">Execution receipt simulation</Link>, "Inspects or exports simulated job records. Rechecking the artifact digest checks consistency with the recorded fields."],
        [<Link key="payments" href="/app/payments">Payment draft</Link>, "Prepares a payment instruction for review. Creating or exporting it does not transfer funds."],
        [<Link key="markets" href="/app/markets">Auction demonstration</Link>, "Illustrates an auction with local example bids. The demonstration provides no private onchain bidding or settlement."],
        [<Link key="playground" href="/app/playground">Privacy playground</Link>, "Explores disclosure choices with illustrative inputs. Its display does not enforce a cryptographic disclosure policy."],
      ]}/>
    </> },
  ],
};
