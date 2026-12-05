# Robinhood Chain deployments

## Native USDG vault

The native USDG workspace is at `/app/usdg` on Robinhood Mainnet (chain ID 4663). The App enables wallet operations after verifying the deployed vault, verifier and issuer against the release configuration. This checkout ships without a verified production address or production proof parameters. [Vault source](../contracts/RobinhoodUsdGVerificationVault.sol) · [Holder instructions](usdg-holder.md)

Robinhood and Paxos both list `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` as the native USDG token. Its six decimal places make one USDG equal to 1,000,000 base units. Paxos lists a separate OFT adapter for messaging. The vault pins the ERC-20 proxy address. A future cross-chain release would also need proof of a remote debit, authenticated peers, finality and recovery on both chains. [Robinhood token registry](https://docs.robinhood.com/chain/contracts/) · [Paxos mainnet contracts](https://docs.paxos.com/guides/stablecoin/usdg/mainnet)

### Custody and settlement

| Operation | What the candidate enforces |
| --- | --- |
| Shield | The holder approves the vault for their USDG and submits a public deposit. The vault escrows the exact token amount as pending. The holder can reclaim an unsettled deposit. A proof must authorize the confidential credit before its amount counts as settled backing. |
| Confidential transfer | The recipient checks and saves the opening of their proposed new balance, then authorizes that exact transition statement. The sender submits the transfer. The vault consumes the recipient’s approval and updates both commitments atomically after the proof establishes a matching debit and credit. Either wallet can decline the transfer, and the recipient can revoke an unused approval. |
| Unshield | The holder presents a proof for the confidential debit and redeems the public amount to their own wallet. The vault updates backing and checks the actual token movement. |
| Pause and cap | The deployment starts paused. The guardian controls admission. Pending plus settled backing cannot exceed the constructor cap. Pausing new deposits and transfers preserves owner cancellation, completion of outstanding deposits and verified exits. |
| Holder balance and recovery | Public observers can see addresses, commitments, deposits and redemptions. The holder companion reads a private balance by matching the saved opening to the vault's current commitment. It saves the previous and proposed openings so a holder can recover after settlement or cancellation. |

For Shield, the owner first calls `requestShield(nonce, amount)`. The resulting request ID identifies the pending entry for `cancelShield(id)` or the later `execute(transition, proof)`. For transfers, the recipient checks the proposed state and obtains the contract’s `statementHash(transition)` from the verified deployment. They authorize it with `setIncomingApproval(statement, true)`. Passing `false` revokes an unused approval. The sender then calls `execute` with the exact transition and proof. Unshield also uses `execute`; the recipient field must equal the owner. A changed balance reference requires a fresh statement and proof.

The vault pins the verifier address and checks its runtime code hash. The development Solidity verifier embeds a circuit-specific Groth16 verification key. It recomputes the complete EIP-712 statement using the calling vault’s domain. A transfer requires independent sender and recipient proofs that open the same positive amount commitment. Shield and Unshield each require one holder proof. The circuit checks each old and new balance commitment and enforces exact arithmetic in six-decimal base units across the full uint256 range. [Proof specification and local commands](../proofs/usdg/README.md)

The development setup generates fresh parameters on one machine. Production needs a reviewed circuit, a verifiable multiparty setup, an independently reproduced verifier runtime and a wallet flow that can restore a holder’s opening before redemption. Before opening admission, check a known valid proof and an altered proof through the released verifier on the target chain. This exercises its BN254 precompiles. The archive RPC preflight below checks the live issuer token separately. [Ethereum pairing precompile](https://eips.ethereum.org/EIPS/eip-197)

The issuer can pause USDG, freeze addresses, wipe frozen balances and upgrade its token implementation. Those controls can delay redemption or affect backing even while the vault’s internal accounting remains unchanged. Monitor the issuer proxy and reconcile the actual vault balance against pending and settled obligations. A change in the issuer implementation requires reassessing its behavior. [Paxos contract and administrative roles](https://github.com/paxosglobal/usdg-contract)

### Verify the underlying on mainnet

Use a Robinhood Mainnet archive RPC that serves historical state and canonical hash selectors (EIP-1898). Configure the existing server-side RPC setting with your provider. The following command uses public reads only.

```sh
npm run assets:preflight:mainnet
```

The observation includes the genesis-checked network, finalized block hash, issuer token address, symbol, decimals, pause state, proxy code hash, EIP-1967 implementation address and its code hash. All state reads use one canonical hash, and the script rechecks the block before returning. A failed read leaves the observation inconclusive. A successful observation identifies the issuer contract only. It does not authorize a deposit or validate a ZENO deployment. [Official Robinhood RPC configuration](https://docs.robinhood.com/chain/connecting/)

On 4 December 2026 the public network and issuer records agreed on the token address. The public RPC checks could read the chain and finalized block header, but neither the default RPC nor the uncredentialed archive endpoint returned the complete data needed for the token and implementation checks. The archive provider requested a personal token. This review produced no fully verified live preflight, gas quote or deployment transaction for the USDG vault.

### Prepare a deployment for signer review

1. Build with the repository’s pinned Solidity 0.8.28 compiler and run the vault, planner and token identity tests.

   ```sh
   npm run contracts:compile
   npm run test:assets:usdg
   ```

2. Import and verify the published ceremony files. Set `RELEASE_DIR` to the verified artifact directory and obtain both the manifest SHA-256 and the verifier runtime hash from the independently reviewed release record. Generate an unsigned creation transaction for the verifier. The planner checks the supplied-ceremony manifest, hashes the generated source, recompiles the verifier and checks its runtime hash before quoting gas. Review the creation data, sender, fee ceiling and pending nonce in your deployment wallet. After signing, wait for finality and set `VERIFIER_ADDRESS` from the successful creation receipt. [Verify ceremony parameters and build the verifier](../proofs/usdg/README.md#production-parameters-and-recovery)

   ```sh
   npm run assets:plan:usdg -- verifier \
     --sender "$DEPLOYER_ADDRESS" --artifacts "$RELEASE_DIR" \
     --manifest-sha256 "$ZENO_USDG_ARTIFACT_MANIFEST_SHA256" \
     --verifier-code-hash "$VERIFIER_CODE_HASH"
   ```

3. Generate the unsigned vault creation transaction with the designated guardian and the approved cap in six-decimal USDG base units. This step checks that the verifier at the confirmed address matches the reviewed runtime. Both planners quote the current pending nonce and gas price. Recheck the plan if the sender’s nonce changes before signing.

   ```sh
   npm run assets:plan:usdg -- \
     --sender "$DEPLOYER_ADDRESS" --guardian "$GUARDIAN_ADDRESS" \
     --verifier "$VERIFIER_ADDRESS" --verifier-code-hash "$VERIFIER_CODE_HASH" \
     --cap-units "$USDG_EXPOSURE_CAP_UNITS"
   ```

4. Before a signer approves a deployment, independently review the vault, circuit, verifier, parameters and release bytecode. Rehearse witness backup, cancellation, redemption and restoration with the release artifacts. USDG holders use their own openings and approve their own state transitions.
5. Record the finalized creation receipt and verify the actual runtime, issuer address, verifier and code hash, guardian, cap, paused state and initial liabilities at a common finalized checkpoint. Publish a deposit address in the product only after the application validates this new installation. The mock installer, its manifest format and its operator settlement path cannot be reused as evidence for a USDG deployment.

The vault, token-preflight and unsigned-planner suite includes fast contract tests with a preselected proof fixture. A separate end-to-end test deploys the Solidity verifier with the key generated from the actual circuit. It shields with a test token, settles a private transfer and lets both holders redeem during a pause. The vault rejects altered proofs and reuse across vaults. Run both suites when reviewing a release. [Groth16 tests](../proofs/usdg/README.md#run-the-development-workflow)

### Connect the App to the verified release

Set these server environment variables from the reviewed release record. The only credential-bearing setting in this table is the optional provider URL. Keep it server-side. The holder companion checks the artifact manifest and its proving files locally.

| Environment variable | Value |
| --- | --- |
| `ZENO_ROBINHOOD_MAINNET_RPC_URL` | Robinhood Mainnet archive endpoint supporting finalized blocks and canonical EIP-1898 state reads |
| `ZENO_USDG_VAULT_ADDRESS` | Deployed verification vault address |
| `ZENO_USDG_VAULT_DEPLOYMENT_TX` | Finalized direct creation transaction hash for this vault |
| `ZENO_USDG_VAULT_CODE_HASH` | Keccak-256 of its deployed runtime, including constructor immutables |
| `ZENO_USDG_VERIFIER_ADDRESS` | Deployed verifier with the reviewed circuit-specific key |
| `ZENO_USDG_VERIFIER_CODE_HASH` | Keccak-256 of its independently reproduced runtime |
| `ZENO_USDG_ISSUER_PROXY_CODE_HASH` | Reviewed USDG proxy runtime hash |
| `ZENO_USDG_ISSUER_IMPLEMENTATION` | Reviewed implementation address in the issuer's EIP-1967 slot |
| `ZENO_USDG_ISSUER_IMPLEMENTATION_CODE_HASH` | Reviewed implementation runtime hash |
| `ZENO_USDG_ARTIFACT_MANIFEST_SHA256` | SHA-256 of the approved proof release's exact `manifest.json` bytes, as 64 lowercase hex digits without a prefix |

Visit **ZENO App → USDG vault**. The App reads `GET /api/protocol/usdg` for the verified deployment. Each signing action rechecks the release, checks the selected account and network, compares the wallet provider's contracts to the pinned deployment, and simulates the call. The owner can refund a pending Shield by request ID. The vault accepts pending Shield proofs and redemptions during an admission pause, subject to token transfer availability. The guardian opens new deposits and transfers through the verified vault after completing the release checks.

Wallets pay their own gas. Each holder prepares proofs locally and keeps a backup of the previous and proposed private openings before submitting the corresponding state transition. Public deposit receipts provide the nonce, amount and request ID needed to recover an interrupted deposit. [Use the holder companion](usdg-holder.md)

## Existing mock USDC trial

ZENO Assets supports a standalone mock portfolio on Robinhood Chain mainnet (4663) or Robinhood Chain Testnet (46630). Choose one network per application instance. The atomic installer creates a new six-decimal faucet token and its custody endpoint. The endpoint supports Shield, Send and Unshield. It has no remote peer. The two deployments have independent supplies and keys should be managed separately.

### Prepare the accounts

The deployment wallet pays for installation. The settlement operator signs subsequent encrypted state transitions and is fixed at deployment. For a single-wallet deployment, set both addresses to the same funded account and use wallet mode below. You can also use separate accounts. Each signing wallet needs ETH on the selected network for its transactions. The faucet token is available to users after deployment. Its faucet does not provide gas. [Network and RPC settings](https://docs.robinhood.com/chain/connecting/) · [Deploying a contract](https://docs.robinhood.com/chain/deploy-smart-contracts/)

Use Node.js 24 with project dependencies installed. The CLI reads exported environment variables. Set `ZENO_ROBINHOOD_RPC_URL` to your server-side provider if needed. Its chain ID and genesis must match the selected Robinhood network. On systems with slow IPv4/IPv6 fallback, this Node setting can help:

```sh
export NODE_OPTIONS='--network-family-autoselection-attempt-timeout=3000 --dns-result-order=ipv4first'
```

### Try the dashboard on testnet

1. Request test ETH for the deployment wallet on Robinhood Testnet (46630). The same address can act as settlement operator. Each user wallet also needs test ETH to submit requests. [Robinhood faucet](https://faucet.testnet.chain.robinhood.com/)
2. Set `DEPLOYER_ADDRESS` and `OPERATOR_ADDRESS` to the public addresses you chose. Run `npm run assets:robinhood -- wallet --chain 46630 --sender "$DEPLOYER_ADDRESS" --operator "$OPERATOR_ADDRESS"`. Review the installer in your wallet. Leave the CLI open to register the finalized deployment.
3. Start `npm run dev:testnet` and `npm run assets:relay:testnet` in separate terminals. The testnet launcher uses wallet-approved settlements, allows test wallets to participate, and defaults to a per-settlement cap of 0.0001 test ETH. To limit participants or change the cap, export `ZENO_ASSET_ALLOWED_WALLETS` or `ZENO_ASSET_OPERATOR_TX_BUDGET_WEI` in both shells. The ledger and key directory default to the testnet profile.
4. Open **ZENO App → Assets**, select **Testnet**, and claim mock USDC. Shield a small amount. Confirm its settlement from the operator wallet under **Activity**. Send part to a second test wallet, then unshield there. Each operation has a source transaction and a settlement transaction to check in the testnet explorer.

The dashboard header switches the wallet network and requests a fresh sign-in message for that chain. During this trial, Mainnet offers wallet and network inspection. Switching back to Testnet restores the testnet portfolio and requests.

### Run the Testnet trial on Vercel and Upstash

The public website can run the entire single-chain mock USDC trial on Vercel with Upstash for Redis. Each participant signs their own requests. The funded operator reviews and signs each settlement from **App → Activity** on Testnet. Opening Activity with the operator wallet reconciles outstanding requests against finalized chain events, including transactions whose sender closed the App. Progress also updates when a participant checks a request.

Install the Testnet contracts with the wallet procedure below using chain **46630**. The installer verifies the final receipt and saves the public manifest. Set the following variables in the Vercel project's **Production** environment and redeploy.

| Variable | Production setting for the mock Testnet trial |
| --- | --- |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Read/write Upstash REST integration already used for wallet sessions. The matching `UPSTASH_REDIS_REST_*` pair also works. |
| `ZENO_ASSET_NETWORK` | `robinhood-testnet` |
| `ZENO_ASSET_OPERATOR_MODE` | `wallet` |
| `ZENO_ASSET_ALLOWED_WALLETS` | `*` opens the trial to all signed-in Testnet wallets, subject to admission and storage limits. |
| `ZENO_ASSET_OPERATOR_TX_BUDGET_WEI` | Maximum operator fee per transaction, e.g. `100000000000000` wei in test ETH. |
| `ZENO_ROBINHOOD_ASSET_MANIFEST_JSON` | Contents of the finalized `.zeno/robinhood-assets-46630.json` from this installation. |
| `ZENO_TESTNET_KMS_WRAPPING_KEY` | Sensitive, server-only variable. Generate 32 random bytes with `openssl rand -hex 32`. Save an independent private backup. |

Keep the database and namespace stable across releases. The operator key service encrypts its persistent key bundle under the wrapping key. Active balance preimages must survive function restarts. Use a dedicated database for the trial or isolate previews from its production data and capacity. Configure Redis to reject writes when full and disable eviction. Losing the database or wrapping key can make existing confidential balances unrecoverable. The operator has the ability to open test amounts. The separate standalone Engine uses a browser-held decryption key.

The free-tier trial has a lifetime allowance of 384 ciphertext slots and 64 additional slots for settlement retries. Admission reserves space for settlement and full withdrawals. Each wallet can have four ordinary requests outstanding. At capacity, participants with a funded balance can use their reserved full Unshield. Repeated cancellations and changed balances can exhaust the retry allowance. The service retains commitments and their preimages across releases. Monitor capacity and keep the trial database backed up.

After deployment, open **Docs → Status** and verify the installation link. Sign in with two Testnet wallets, claim mock USDC in the first, Shield, Send to the second and Unshield there. Use the operator wallet to settle each request. Inspect each finalized receipt in Activity and verify the public balance after Unshield. These transactions use faucet mock USDC and test ETH.

### Run the Testnet operator behind the Vercel App

Use the same release on Vercel and on one always-on Node.js 24 host with HTTPS and a persistent disk. The public App sends the signed-in wallet's Testnet asset requests to that host. The host checks the wallet session, stores the encrypted ledger, runs the key service and indexes finalized transactions. The operator approves settlement in its wallet from **Activity**.

1. Install the Testnet contracts with the wallet procedure below. After finality, the installer writes `.zeno/robinhood-assets-46630.json`. Supply the contents of that public JSON file as `ZENO_ROBINHOOD_ASSET_MANIFEST_JSON` on the operator host. Alternatively, mount the file and point `ZENO_ROBINHOOD_ASSET_MANIFEST` at it. Both sources undergo the same on-chain verification.
2. Configure the production environments as shown below. Replace the example paths with locations on the attached disk. Use a dedicated HTTPS origin that you control for the operator. It receives the wallet session cookie and can handle confidential test amounts.

| Set on | Variable | Value |
| --- | --- | --- |
| Vercel and operator | `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Same Redis REST URL and read/write token used for wallet login. The existing `UPSTASH_REDIS_REST_*` pair also works. |
| Vercel and operator | `ZENO_AUTH_NAMESPACE` | Same explicit production namespace, for example `zeno-workspace-production`. Use a different namespace for previews. Wallets sign in again after a change. |
| Vercel and operator | `ZENO_APP_ORIGIN` | Public App origin, e.g. `https://zenoprivate.tech`. |
| Operator | `ZENO_DB_PATH` | Persistent SQLite ledger path, e.g. `/data/zeno/protocol.sqlite`. |
| Operator | `ZENO_ASSET_KMS_DIR` | Private directory on the persistent disk, e.g. `/data/zeno/asset-keys`. Keep the original keys and ledger together when restoring a backup. |
| Operator, optional | `ZENO_ROBINHOOD_TESTNET_RPC_URL` | Dedicated Robinhood Testnet RPC. The public endpoint is the default. Chain-specific RPC settings take priority over the existing shared `ZENO_ROBINHOOD_RPC_URL` setting. |
| Vercel only | `ZENO_TESTNET_ASSET_BACKEND_ORIGIN` | HTTPS origin of the operator host. Use the origin alone, with no path or credentials. |

3. On the operator host, initialize the SDK submodule, install dependencies and build the application. Set the host's start command to `npm run assets:host:testnet`. It starts the production HTTP server and the relay as the same service with the Testnet wallet profile. The host routes HTTPS to its configured `PORT`. Configure the hosting service to restart the process on failure.

   ```sh
   git submodule update --init -- packages/sdk/zeno-sdk
   npm ci
   npm run build
   npm run assets:host:testnet
   ```

4. Redeploy Vercel with the updated code and settings. Sign in to **App → Assets** on chain 46630, claim mock USDC and Shield a small test amount. Approve settlement from the configured operator wallet in **Activity**. Send some of that balance to a second test wallet and Unshield there, settling each request. Check each wallet's final balance and the finalized transaction receipts.

### Review and install with a wallet

First set `DEPLOYER_ADDRESS` and `OPERATOR_ADDRESS` in your shell to the two chosen public addresses. Change `4663` to `46630` in these commands to target testnet. Run the read-only estimator:

```sh
npm run assets:robinhood -- plan --chain 4663 --sender "$DEPLOYER_ADDRESS" --operator "$OPERATOR_ADDRESS" --out /tmp/zeno-deployment-plan.json
```

The report includes the estimated gas, gas-price quote, wallet funding, data hash, and a maximum fee estimate using 20% gas-limit headroom. The output file includes the complete unsigned creation transaction. A new quote may differ as network fees change.

For MetaMask or another browser wallet, run:

```sh
npm run assets:robinhood -- wallet --chain 4663 --sender "$DEPLOYER_ADDRESS" --operator "$OPERATOR_ADDRESS"
```

Open the private loopback URL printed by the command in the browser containing the deployment wallet. Review the selected chain, accounts, gas and deployment hash, then click **Review in wallet**. Your wallet presents a zero-value contract creation transaction for approval. Confirm the destination network and fee there. The local review server verifies the wallet network and genesis and expires after 15 minutes. A changed account nonce, insufficient balance or increased gas requirement requires attention before signing.

The CLI and page display a transaction hash and a recovery command. Leave the CLI running: it waits for the deployment receipt and L2 finality, verifies the reviewed installation, then saves the corresponding manifest automatically. If the CLI exits, use `record` with the original hash after finalization. For example, with `DEPLOYMENT_TX` set to that hash:

```sh
npm run assets:robinhood -- record --chain 4663 --sender "$DEPLOYER_ADDRESS" --operator "$OPERATOR_ADDRESS" --tx "$DEPLOYMENT_TX"
```

Recording verifies the creation input, signer, chain identity, canonical receipt, finality, installed bytecode, operator and token binding. It writes `.zeno/robinhood-assets-4663.json` by default. If the result is still pending finality, retry the same hash. A different existing manifest is preserved. `--out PATH` lets you inspect a second deployment separately. Point the application at an alternate manifest using `ZENO_ROBINHOOD_ASSET_MANIFEST`.

### Externally signed deployments

A hardware or offline signer may use the unsigned plan. Sign the chain-protected zero-value creation data and the reviewed nonce and gas limits. Save the signed raw transaction in a local file. To broadcast it after review, set `SIGNED_TX_FILE` to that file and `FEE_BUDGET_WEI` to your total deployment fee ceiling in wei:

```sh
npm run assets:robinhood -- broadcast --chain 4663 --sender "$DEPLOYER_ADDRESS" --operator "$OPERATOR_ADDRESS" --signed "$SIGNED_TX_FILE" --max-fee-wei "$FEE_BUDGET_WEI"
```

The CLI checks the external signature, EIP-155 chain ID, factory creation data, operator, zero value, nonce, account balance and signed gas ceiling before submission. Repeating this command for already-submitted bytes reports their original hash. The same `record` workflow also accepts a creation transaction broadcast directly by your wallet.

### Activate the application

Select `ZENO_ASSET_NETWORK=robinhood-mainnet` or `robinhood-testnet` and use the manifest for that network. Configure `ZENO_ASSET_ALLOWED_WALLETS` with comma-separated public addresses for the participating accounts, including both sides of a Send. Set `ZENO_ASSET_OPERATOR_TX_BUDGET_WEI` to the maximum gas expense you approve for one settlement, in wei. Keep a separate database and KMS directory per stage. The website and relay must see the same profile, persistence and configuration.

**Wallet mode.** Set `ZENO_ASSET_OPERATOR_MODE=wallet`. The operator signs in on the pinned operator account and manually reviews each settlement in **ZENO App → Activity**. This mode needs its public address, gas and per-settlement budget. The signing key stays in the wallet. An operator running a single-wallet trial can connect that same address as a user, claim mock USDC, submit a Shield request and then approve its settlement. A transfer needs a second permitted recipient address. The relay can index finalized requests after the user's tab closes. Manual approval is required to advance each pending settlement.

**File mode.** Set `ZENO_ASSET_OPERATOR_MODE=file` for unattended settlement. Configure `ZENO_ASSET_OPERATOR_KEY_FILE` as an owner-only server file containing the matching operator’s private key. Configure `ZENO_ASSET_OPERATOR_DAY_BUDGET_WEI` for the total daily service gas limit. A dedicated funded operator wallet helps keep its relay nonce and sponsor budget independent of other transactions. The allowlist and both fee limits apply when the service sponsors a settlement.

Start the website and `npm run assets:relay` with these settings. Open **ZENO App** on the configured network. Source requests and balance updates appear as confirmed after the corresponding L2 blocks reach finality.

If settlement pauses after a Shield deposit, open **Activity** with the depositing wallet on the source network. Select the pending request, choose **Review cancellation**, and confirm the gas fee in your wallet. A successful cancellation returns the full pending deposit in mock USDC, even if the operator is out of gas or your wallet has lost sponsorship. Activity shows the cancellation transaction once it reaches finality.

The KMS can read amounts during admission and state refresh. Confidential sends hide the amount from public calldata but expose participating accounts. Deposits and redemptions disclose the public token amount. The contract pins the faucet token by runtime code and cannot escrow a valuable third-party ERC-20. An operator outage can delay settlement; the sender may cancel a pending request on the source contract, including a deposited, uncredited shield. [Asset key management](assets-kms.md)

The standalone endpoint caps confirmed confidential issuance at 10,000 mock USDC. A shield request escrows its underlying immediately. Pending deposits do not reserve issuance slots, allowing the operator to settle other admitted requests in any order. If a request would exceed capacity, its wallet may cancel and reclaim the whole deposit or wait for redemption to free capacity. The separate local two-chain profile also reserves capacity for pending deposits to cover its in-flight bridge credits.
