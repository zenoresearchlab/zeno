# ZENO — The Confidential Interoperability Protocol

ZENO connects a wallet-authenticated cross-chain request to computation on encrypted inputs and recipient-controlled disclosure. The dashboard includes a working two-chain development route and a BFV engine with browser-side encryption and server-side evaluation. Robinhood Chain is the initial public ecosystem.

**Connect everything. Reveal only what's necessary.**

The V2 engineering review covers reserve reconciliation, mock-asset admission controls, disclosure logging and a two-wallet bridge round trip. [Engineering audit](docs/development/protocol-v2-audit.md) · [Implementation and test report](docs/development/protocol-v2-report.md) · [Cryptographic inventory](docs/security/post-quantum-architecture.md) · [Swap design](docs/development/confidential-swap.md)

The [local protocol documentation](http://localhost:3000/docs) covers the four components, the two encryption contexts and the trust assumptions for each network. Start with the [SDK quickstart](http://localhost:3000/docs/developers/quickstart) or check [networks and deployments](http://localhost:3000/docs/deployments).

## Run the dashboard

Use Node.js 24 with native SQLite support and an EVM wallet that supports signing messages. From the repository root, initialize the SDK submodule before installing dependencies.

```sh
git submodule update --init -- packages/sdk/zeno-sdk
npm ci
npm run dev:testnet
```

Open [ZENO App](http://localhost:3000/app) to use confidential assets, or [ZENO Console](http://localhost:3000/dashboard) to inspect the protocol. Use **Connect Wallet** and sign the one-time wallet message. Both applications share the Privy connection, session and network configuration. The landing page, documentation and changelog remain public.

The testnet launcher selects Robinhood Testnet (46630). Use **Testnet** or **Mainnet** in the dashboard header to switch your wallet and sign in on that network. Start `npm run assets:relay:testnet` in another terminal to index the testnet installation. Shield, Send and Unshield unlock once its deployment is verified and the operator is ready. [Run the testnet trial](docs/robinhood-deployment.md#try-the-dashboard-on-testnet)

### Wallet sign-in on Vercel

1. Connect an **Upstash for Redis** database to the Vercel project and select **Production** as an environment. The App uses this shared store for wallet challenges, session tokens and API rate limits across function instances. [Vercel Marketplace integration](https://vercel.com/marketplace/upstash)
2. In **Settings → Environment Variables**, check for either matching server-side pair: `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, or `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Use the HTTPS REST endpoint and a read/write token. Keep the token out of browser variables and source control. [Upstash REST configuration](https://upstash.com/docs/redis/features/restapi)
3. Deploy the updated code with Node.js 24. If you changed environment variables after the last deployment, redeploy. Open `/app`, connect the wallet, sign the challenge, and reload the page to confirm the session is restored.

If sign-in reports missing storage, check that both variables belong to the environment you deployed. For previews, connect a preview database or use a distinct namespace. The default namespace includes the project, environment, preview branch and asset profile. Set `ZENO_AUTH_NAMESPACE` explicitly when multiple services should share sessions, for example a separately hosted asset key service. Use **the same namespace only within the same trusted environment**. Users sign in again after changing the session store or namespace.

On Vercel, signed-in wallets can run the standalone BFV Engine using the same Redis integration. Inputs and encrypted results expire 24 hours after registration. The browser keeps the decryption key in its originating tab. The service accepts up to 60 new input pairs per wallet per hour and 160 active pairs per namespace. The local Gateway and its linked executions use a shared SQLite ledger.

The hosted mock USDC trial uses Vercel, Upstash Redis and a settlement operator who signs in a wallet. Once the Testnet contracts are finalized and configured, participants can claim faucet tokens, Shield, Send and Unshield. Public deployment checks are available at `/docs/status` and `/api/status`. [Configure the Testnet trial on Vercel](docs/robinhood-deployment.md#run-the-testnet-trial-on-vercel-and-upstash)

## Robinhood Mainnet USDG candidate

Open **ZENO App → USDG vault** for native Paxos USDG on Robinhood Mainnet. The wallet can request or refund a deposit, settle Shield and Unshield proofs, and approve or execute a confidential transfer. Both holders run the companion on their devices and retain their own recovery files. The App checks the released vault and verifier before enabling transactions. This checkout includes no verified mainnet installation or production parameters. The two-wallet integration test uses real Groth16 proofs and a test token on an isolated chain. [USDG workspace](http://localhost:3000/app/usdg) · [Holder instructions](docs/usdg-holder.md) · [Mainnet release configuration](docs/robinhood-deployment.md#connect-the-app-to-the-verified-release)

## Try ZENO Assets

ZENO Assets supports Shield, confidential Send, and Unshield for a six-decimal faucet token on a verified standalone Robinhood Mainnet (4663) or Testnet (46630) installation. The local two-chain deployment also supports Bridge. Users pay ETH for mainnet wallet transactions. The asset itself is mock USDC. [Set up Robinhood Chain](docs/robinhood-deployment.md)

Start the two local Foundry chains with `npm run gateway:local`, then run `ZENO_LOCAL_CHAINS=1 npm run dev` in another terminal. For already-running local nodes with an older manifest, use `ZENO_LOCAL_CHAINS=1 npm run assets:attach` once. The attacher verifies the existing nodes before adding the asset endpoints. Start `ZENO_LOCAL_CHAINS=1 npm run assets:relay` in a third terminal to continue settlement after closing the browser.

1. Open **ZENO App → Assets**, connect on **Local source** (31337), and select **Get local mock USDC**. A wallet can claim 1,000 six-decimal test tokens once. Provide local gas as described below.
2. Choose **Shield**, review the amount and gas estimate, approve the exact token allowance, then confirm the deposit. **Reveal balance** opens the current wallet’s confidential balance.
3. Use **Send** for another wallet on the same chain, or **Bridge** to credit a wallet on the paired chain (31338). Activity distinguishes the confirmed source debit, assets in transit and the confirmed destination credit.
4. To redeem, bridge back to 31337 and choose **Unshield**. Deposits and redemptions reveal the amount onchain. **Activity** lets a sender grant and revoke time-limited access to one completed transfer amount.

Each deployment pins its own faucet token and encrypted ledger. Confidential balances and transfer amounts use encrypted accounting and a trusted key service. Swap is planned. [Implementation and acceptance report](docs/confidential-assets.md) · [Key custody and disclosure](docs/assets-kms.md) · [Settlement recovery](docs/asset-recovery.md)

## Try an entire cross-chain request

Install Foundry with the `anvil` executable on your path. Start the local chains in a separate terminal and leave them running. The bootstrap binds to loopback, deploys source and receiver contracts and writes their addresses and deployment evidence to `.zeno/local-route.json`.

```sh
npm run gateway:local
```

Start the website with its local routes enabled in a second terminal.

```sh
ZENO_LOCAL_CHAINS=1 npm run dev
```

1. Select **Local source** in your wallet or in the workspace network selector and sign in on that chain. The source is chain 31337 at `http://127.0.0.1:8545`. The destination is chain 31338 at `http://127.0.0.1:8546`.
2. Fund your wallet with local gas if needed. Replace `<wallet-address>` with your public address in `cast rpc --rpc-url http://127.0.0.1:8545 anvil_setBalance <wallet-address> 0xde0b6b3a7640000`. This sets a balance of one disposable local ETH. Repeat on port 8546 for wallet-signed contract deployment or administration on the destination.
3. Open **Gateway → Messaging**, select **Encrypted Computation**, enter two integers from 0 through 255 and keep your connected account as the recipient. **Encrypt & Send** encrypts the inputs and obtains the source fee estimate. Review the quote and select **Sign source transaction**.
4. In **Activity**, inspect the source receipt, destination delivery, and result registration. If delivery is interrupted, use **Check / resume delivery** on the same message.
5. Follow **Inspect encrypted result** in the same tab. Select **Decrypt Result** to open the output. For addition with inputs 17 and 25, the result is 42. A page reload or a wallet change discards the tab’s decryption key.

The Contracts workspace also accepts a registered encrypted addition for the experimental counter. Its evaluator signs the state change. Later updates use the Engine payload API with the previous encrypted output and a same-key operand.

These chains are disposable. Each restart creates a new deployment. Keep the bootstrap and website pointed at the same manifest and RPC ports. Use a new database for a fresh workspace if you also want to start with empty history.

## Protocol components

| Dashboard | Working capabilities |
| --- | --- |
| Gateway | Encrypt inputs, quote source gas, sign a source transaction, verify a domain-bound source event, deliver to the receiver, record the encrypted result and inspect a wallet’s history. |
| Engine | Encrypt two unsigned 8-bit inputs in the browser, evaluate one BFV addition, subtraction or multiplication on the server, and decrypt the signed integer result in the original tab. |
| Contracts | Deploy and inspect local CrossChainReceiver and EncryptedCounter contracts. Inspect registered result digests, contract state and permissions. Token and auction interfaces are design references. |
| SDK | Import `connectProtocolClient` from `@zenoresearchlab/sdk` in a browser on the workspace origin. The app uses the same package for wallet sessions, asset reads, encryption and transaction review. See the [SDK build and browser example](https://github.com/zenoresearchlab/zeno-sdk#readme) or open `/docs/developers/api-reference` for method signatures. |

Overview counts and history come from the signed-in wallet’s records. The network panel checks RPC identity and the latest block. Public mainnet (4663) and testnet (46630) use Robinhood’s documented configuration. Confidential messaging is enabled only on the verified local pair. [Robinhood Chain network configuration](https://docs.robinhood.com/chain/connecting/)

Older educational tools remain accessible through their existing `/app/*` routes after sign-in. Their plaintext simulations are labelled separately from Engine executions and on-chain receipts.

## Storage and configuration

| Setting | Purpose |
| --- | --- |
| `NEXT_PUBLIC_PRIVY_APP_ID` | Optional build-time override for ZENO’s public Privy App ID. Allow the deployed website origin in the Privy app’s domain settings. |
| `ZENO_DB_PATH` | SQLite database for sessions, ciphertexts, execution history and request checkpoints. Defaults to `.zeno/protocol.sqlite`. Use a persistent, access-controlled volume for a long-running Node server. |
| `ZENO_APP_ORIGIN` | Canonical website origin for wallet authentication. Set to the HTTPS origin behind a trusted reverse proxy. Loopback HTTP is supported for development. |
| `ZENO_LOCAL_CHAINS=1` | Expose the two loopback development networks to the dashboard. |
| `ZENO_LOCAL_SOURCE_PORT`, `ZENO_LOCAL_DESTINATION_PORT` | Optional distinct ports for the disposable EVMs. Set identical values in both terminals. Defaults are 8545 and 8546. |
| `ZENO_GATEWAY_MANIFEST` | Override the local route manifest location for both the bootstrap and server. Defaults to `.zeno/local-route.json`. |
| `ZENO_ASSET_ADMISSION_MODE` | Defaults to `open`. Set `exit-only` to pause new Shield, Send and outward Bridge requests through the service. Users can still return to their own wallet on the custody chain and redeem. |
| `ZENO_ASSET_MAX_SHIELD_UNITS` | Per-request application limit in six-decimal mock token base units. For example, `250000000` admits up to 250 mock USDC. Defaults to the contract ceiling of `10000000000`. Zero closes new deposits. |

The local relay uses the disposable destination node’s unlocked development account. Keep these RPCs on loopback. A public deployment needs a production transport, provisioned endpoints, appropriate finality rules, durable storage and a separately secured operator.

## Confidentiality and trust model

- **Wallet access.** Privy manages the external wallet connection. ZENO uses that wallet for signatures, network changes and transactions. The server verifies the signature of a domain-, account- and chain-bound challenge. The nonce expires after five minutes and is consumed once. The server stores a hash of the eight-hour session token. Reloading a dashboard URL restores its signed session while Privy reconnects the wallet. Signing resumes after the provider confirms the original account and chain. A confirmed account or network change, expiry or sign-out locks the workspace.
- **Computation.** The browser and Node evaluator use the same MIT-licensed Microsoft SEAL implementation through `node-seal`. BFV fits the MVP because it supports exact integer arithmetic and both runtimes can load the same ciphertext format through WebAssembly. The fixed context uses polynomial modulus degree 4096 and a 128-bit security parameter set. A single arithmetic operation fits the supported input range and noise budget. The evaluator receives ciphertexts, the operation and routing metadata. It cannot prove a confidential input lies within the range enforced by the official client. [Microsoft SEAL](https://github.com/microsoft/SEAL)
- **Disclosure.** The sending wallet is the supported recipient. Access checks apply on the server and decryption requires the BFV key in the original tab. The wallet signing key and BFV key have separate roles. A reload, disconnect or wallet change clears the BFV key. The retrieval log records that the authorized wallet fetched ciphertext. Only the browser sees the decrypted number.
- **Transport and correctness.** A trusted operator checks the confirmed source event and delivers to a verified destination receiver. One confirmed block is sufficient for these two local EVMs. On-chain digests bind the registered ciphertext to a request. Computation correctness still depends on the evaluator. Cross-wallet key distribution, proof-verified evaluation, production finality and public confidential routes remain development work.
- **Visible metadata.** Wallet addresses, endpoints, route, operation, timestamps and commitments may be visible to the server or chain observers. Confidentiality of inputs and results does not provide anonymity.

## Validation

```sh
npm run lint
npx --no-install tsc --noEmit
npm run contracts:compile
npm test
npm run test:gateway
npm run test:assets
npm run test:robinhood
npm run build
```

The gateway integration test requires Anvil. It launches two temporary local nodes and exercises delivery, recovery, replay rejection, encrypted computation, disclosure, deployment and contract permissions. Unit tests cover wallet authentication, authorization, BFV arithmetic and cancellation, malformed inputs and existing workspace behavior. The local contracts ship with compiled artifacts. Regenerate them with `SOLC=/path/to/solc node scripts/compile-local-contracts.mjs` using Solidity 0.8.28.

## Source map

| Area | Implementation |
| --- | --- |
| Dashboard routing and responsive console | `app/dashboard/`, `components/protocol/` |
| Signed sessions and wallet gate | `app/api/auth/`, `components/wallet/`, `lib/auth/` |
| Authenticated protocol APIs and storage | `app/api/protocol/`, `lib/protocol/` |
| Encryption, evaluation and disclosure | `lib/engine/` |
| Gateway, manifests and contract reads | `lib/gateway/`, `lib/contracts/`, `contracts/`, `scripts/gateway-local.mjs` |
| Browser SDK and standalone example | [packages/sdk/zeno-sdk](packages/sdk/zeno-sdk) |
| Public narrative, 3D illustration and documentation | `app/page.tsx`, `app/engine-model.tsx`, `app/docs/` |

The landing hero follows encryption, computation and disclosure. Drag it or use the arrow keys to rotate, and press Home to reset. An isometric fallback is available while WebGL loads. Existing photograph credits are in `public/images/CREDITS.md`.

## GitHub changelog

The landing page links to the [Zeno repository](https://github.com/zenoresearchlab/zeno)
and to `/changelog`. The changelog checks for new GitHub activity every 60 seconds
while open. It includes pushes and changes across branches, with links to the
corresponding GitHub commits or diffs.

For a private repository, configure `ZENO_CHANGELOG_GITHUB_TOKEN` as a server-only
deployment secret. Use a fine-grained GitHub token scoped to `zenoresearchlab/zeno`
with read-only **Contents** access. The changelog makes activity summaries and
branch names visible to website visitors. GitHub checks each visitor's own
repository permissions when they open a commit or diff.

When GitHub is unavailable, the page displays a snapshot of up to 30 published
commits. `next build` refreshes this snapshot from the checkout's `origin/main`
or from a matching GitHub Actions or Vercel deployment of `main`. For another
checkout layout, set `CHANGELOG_PUBLISHED_REF` at build time to a known published
Git ref or full commit SHA. Source archives without Git metadata retain the
snapshot bundled in `lib/changelog-history.json`.
