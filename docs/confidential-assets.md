# ZENO Assets implementation audit

## Starting point

The App Router serves public documentation and the landing page independently of the signed wallet workspace. Privy supplies the EIP-1193 signer. ZENO verifies a single-use, chain-bound wallet challenge and checks its HTTP-only session on the server. The original Assets tool reads an ETH balance and saves local drafts. The SDK already checks the signing account and network.

The Engine runs Microsoft SEAL BFV in the browser and evaluator. Each tab generates its own key pair. Its 20-bit plaintext parameters and two 8-bit example operands cannot represent six-decimal financial units at the required range. Combining accounts under unrelated keys would produce an invalid balance. Its browser-only decryption and result registration remain useful for individual developer executions.

The original source contract and receiver authenticate a one-way, self-addressed message on two disposable EVMs. The Gateway verifies chain identity, deployed bytecode, configured peer, canonical receipts and one-block local finality. Its operator has an unlocked development account. The encrypted counter supports one owner and a previous-state check. Neither contract holds ERC-20 reserves. Existing tests exercise ciphertext computation, wallet authentication, signed messages, retries and disclosure.

## Local asset design

Use one canonical six-decimal mock ERC-20 escrow on chain 31337 and a confidential representation on chain 31338. A wallet submits the request. The operator commits encrypted balance references using compare-and-set. Paired endpoints bind source and destination, the canonical token, parties, nonce and encrypted amount. A confirmed outbound debit remains in flight until the verified destination credit. A return to the canonical chain precedes redemption. Public deposits and redemptions disclose amounts. Sending and bridging disclose the participating addresses and routing metadata.

The local asset profile needs a persistent shared BFV encryption context, a key-free evaluator, and a separate trusted admission/disclosure service. The service must admit only canonical bounded values and authorize disclosures against immutable, server-selected references. This is an operator-trusted development system. Threshold key custody, externally verified computation and consensus finality require separate work before a public deployment.

ERC-7984 provides an architectural reference for account-based confidential quantities and opaque references. OpenZeppelin's MIT-licensed implementation targets Zama's fhEVM coprocessor and access control. The local nodes are ordinary Anvil EVMs and the existing evaluator uses SEAL. This application therefore uses local custody endpoints with authenticated SEAL references and makes no ERC-7984 conformance claim. Robinhood RPC connectivity establishes neither an fhEVM runtime nor a verified asset route. [ERC-7984](https://eips.ethereum.org/EIPS/eip-7984) · [OpenZeppelin contracts](https://docs.openzeppelin.com/confidential-contracts/api/token) · [OpenZeppelin license](https://github.com/OpenZeppelin/openzeppelin-confidential-contracts/blob/master/LICENSE)

## Implementation and acceptance report

ZENO App serves Assets and Activity at `/app` and `/app/activity`. ZENO Console remains at `/dashboard`. Both use the same session and wallet signer. The asset client adds deposit, confidential transfer, bridge, redemption, authorized balance and transfer disclosure to the protocol SDK. Console Engine results still use the existing per-tab disclosure policy.

| Operation | Confirmed behavior |
| --- | --- |
| Shield | The canonical endpoint accepts only the pinned six-decimal mock token. The wallet approves an exact allowance and deposits. The contract measures the received tokens and reserves pending deposits. The operator credits the encrypted balance against that specific request. |
| Send | Admission binds a sealed amount to the deployment, chain, two accounts, operation and nonce. The key-free evaluator calculates the encrypted debit, credit and comparison lanes. The contract updates both previous-state commitments atomically. |
| Bridge | The source commits a debit and a unique outbound request. The Gateway verifies its canonical source receipt, configured endpoint, recipient, asset and request domain. The destination credits the encrypted operand once. Independent messages can arrive in either order. |
| Unshield | The canonical endpoint applies the confirmed encrypted debit and transfers out the exact public amount in a single settlement transaction. Each request can settle once. A wallet can cancel an unsettled request. |
| Reveal and grant | A separate local key process checks the wallet session. Balance reveal resolves the current onchain commitment. The sender can share one completed transfer amount with a wallet for a specific purpose and expiry, then revoke future access. |

Across both chains, settled confidential balances plus amounts in transit equal canonical backing. Pending deposits remain separately reclaimable. Unsolicited token transfers to escrow do not mint confidential assets. The aggregate cap of 10,000 mock USDC bounds the arithmetic and leaves room for all in-flight credits regardless of delivery order. A delayed bridge can be retried by either participant or the local relay. The source debit cannot be refunded after commitment. [Recovery procedures](asset-recovery.md)

### Verified local deployment

These addresses identify the running pair checked during implementation. A restarted pair has a new deployment identity. Read the active manifest and verify its receipts even if an address repeats.

| Network | Contract | Address |
| --- | --- | --- |
| Local source · 31337 | Mock USDC | `0xe7f1725e7734ce288f8367e1bb143e90bb3f0512` |
| Local source · 31337 | Canonical custody endpoint | `0x9fe46736679d2d9a65f0992f2272de9f3c7fa6e0` |
| Local destination · 31338 | Satellite endpoint | `0xc6e7df5e7b4f2a278906862b61205850344d4e7d` |

### Verification

The two-chain end-to-end test signs actual wallet challenges, claims 1,000 mock USDC for Alice and shields them. Sending 250 leaves Alice with 750 and Bob with 250. Sending 100 across the bridge leaves Bob with 150 on the source and credits 100 on the destination. After the return bridge and a 50-token redemption, Bob holds 200 cUSDC and 50 public mock USDC. The test reads the two encrypted balances, the ERC-20 escrow and the contract backing counter independently. All settle at a combined 950 cUSDC against 950 mock USDC.

The asset suites cover canonical deposits and cancellations, exact approvals, simultaneous debits, replay rejection, wrong-domain delivery, duplicate redemption, interrupted settlement with missing ciphertext, recovery without a browser, expired grants, invalid ciphertext and insufficient balance. They also inspect confirmed Send and Bridge calldata and logs for confidential amounts. A production browser run through Privy used six wallet transactions to claim, approve, shield, send, bridge and redeem fractional mock USDC; it checked balance changes and destination credit. Desktop and mobile checks covered the application switcher and wallet gate.

| Check run on this implementation | Result |
| --- | --- |
| Solidity 0.8.28 compilation | Passed for the existing relay and new token and endpoint contracts |
| Project regression suites | 37 passed |
| Gateway cross-chain integration | 1 passed |
| Asset contract, crypto, SDK, relay and two-wallet integration suites | 10 passed |
| TypeScript, ESLint and Next.js production build | Passed |
| Anonymous production requests | Assets API returned 401, documentation returned 200, and the application route served its wallet gate |

### Implementation map

| Layer | Files |
| --- | --- |
| Contracts and deployment | `contracts/LocalConfidentialAsset.sol`, `lib/contracts/asset-artifacts.json`, `scripts/compile-local-contracts.mjs`, `scripts/gateway-local.mjs`, `scripts/deploy-asset-pair.mjs`, `scripts/assets-local.ts` |
| Engine and disclosure | `lib/engine/bfv.ts`, `lib/assets/asset-*.ts`, `scripts/asset-kms.ts` |
| Gateway and database | `lib/gateway/transport.ts`, `lib/assets/contracts.ts`, `domain.ts`, `service.ts`, `store.ts`, `types.ts`, `scripts/assets-relay.ts`, `app/api/protocol/assets/route.ts` |
| Browser integration | `packages/sdk/zeno-sdk/src/assets.ts`, `packages/sdk/zeno-sdk/src/client.ts`, `components/assets/`, `components/protocol/shell.tsx`, `components/protocol/sdk.tsx`, `app/app/`, `app/docs/` |
| Tests | `tests/assets-e2e.test.mjs`, `tests/asset-contracts.test.mjs`, `tests/asset-crypto.test.mjs`, `tests/asset-sdk.test.mjs`, `tests/asset-relay.test.mjs`, `tests/gateway.test.mjs` |

### Robinhood Chain deployment and trust

The Robinhood deployment tool creates a faucet token and a single custody endpoint in one wallet transaction. The application verifies the network genesis, finalized installation receipt, deployed bytecode, token and operator before enabling asset operations. Shield, Send and Unshield run independently on the selected network. Robinhood deployments have no remote peer. Local Anvil deployments retain their two-chain bridge. [Robinhood deployment guide](robinhood-deployment.md)

These deployments retain a trusted admission, evaluation and key-refresh operator. That operator can read amounts and a dishonest attestor can commit incorrect balances. Addresses, timing, public custody amounts and contract interactions are visible. Valuable assets require an audited custody design, independent key protection and a maintained cryptographic runtime. The pinned node-seal 6 binding embeds SEAL 4.1.2. The asset path accepts sealed, validated client inputs. Replacing this binding and testing migration of existing keys and ciphertexts remain prerequisites for an internet-facing production financial service. [Key management and recovery](assets-kms.md) · [SEAL upstream](https://github.com/microsoft/SEAL)

### Confidential Swap · planned

Swap requires at least two backed confidential assets. A first design can use a funded market maker issuing short-lived signed quotes. Bind each quote to the pair, chain, trader, encrypted input and minimum output, fee, expiry and nonce. Define fixed-point rounding alongside the encrypted pricing and slippage comparisons. Keep reserve changes, both user legs, operator fees and nonce consumption in one verified state transition. Account for liquidity additions and proportional redemptions if a pooled market replaces the maker. Ship only after tests cover stale quotes, concurrent trades, conservation of both assets and confidential outputs. The current UI and SDK execute no swap quotes or trades.
