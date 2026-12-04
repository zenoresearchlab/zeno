# Protocol V2 implementation report

4 December 2026 · Local mock assets · Phase 1 audit and hardening

## Outcome

The acceptance test moved 250 of Alice's 1,000 mock USDC to Bob on another local EVM, returned the 250 to his own address on the custody chain and redeemed them. The final state contained 750 confidential units for Alice, 250 public mock USDC for Bob and 750 mock USDC backing in the vault. The relay completed delivery while the application was in exit-only mode.

This release hardens the existing contracts through the service and SDK. The compiled Solidity bytecode stayed identical. Existing installation manifests and encrypted records remain compatible. The implementation adds no public custody deployment, second asset, new signing authority, package publication or production security claim.

## Implemented changes

| Change | Where it takes effect |
| --- | --- |
| Canonical reserve reconciliation | Assets reads the vault token balance, issued backing, pending deposits and hard ceiling at one block and checks the block hash again. Local reads use a confirmed block. Public-profile reads use the finalized tag. The application shows the checked block, reserves and surplus. Quote and settlement paths check custody. The owner can still cancel a pending deposit when this check fails. |
| Admission controls | The service checks its deposit limit and exit-only policy before creating new requests and when issuing unsigned quotes. The SDK checks the supplied snapshot before signing. Same-wallet returns from the satellite, canonical redemption, cancellation and completion of confirmed operations remain possible. Operators configure the two application settings in the [recovery guide](../asset-recovery.md). |
| Authorized disclosure records | Successful API releases of confidential transfer amounts and balances record the deployment, actor and actor's chain, reader, subject, resource commitment, time, and transfer ID or grant expiry where applicable. Grant mutations and their audit entries commit together. The API withholds plaintext on audit-write failure. Delegated reads recheck the live grant before release. Existing grants remain valid and the migration creates no fictitious historical reads. |
| Public network preflight | A read-only command compares pinned network and endpoint identities, checks finalized bytecode and directional default libraries and reports incomplete evidence. The command has no signer, deployment or enablement path. |
| Product scope | App navigation includes Assets, Activity and Settings. Settings reuses the protected console view. The product shows which mock service or local route is available, which Engine is experimental, and which functions are planned. Educational routes remain accessible outside primary navigation. |
| Cryptographic inventory | The [inventory](../security/post-quantum-architecture.md) includes the installed BFV moduli, wire sizes, noise-budget observations and synthetic measurements from Node and Chrome. It maps the trust and migration requirements of SEAL, TFHE-rs and OpenFHE, FIPS 203 and FIPS 204. |

## Local bridge acceptance

Each quantity below is in whole mock USDC. The tests use six-decimal integer base units. Bob's public column excludes vault escrow. The in-transit amount is known to the test participants and is not an aggregate exposed by the public contract.

| Checkpoint | Alice on A | Bob on B | Bob on A | In transit | Deposit awaiting credit | Vault escrow | Issued backing | Bob public |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Shield submitted | 0 | 0 | 0 | 0 | 1,000 | 1,000 | 0 | 0 |
| Shield credited | 1,000 | 0 | 0 | 0 | 0 | 1,000 | 1,000 | 0 |
| Outbound debit | 750 | 0 | 0 | 250 | 0 | 1,000 | 1,000 | 0 |
| Bob credited on B | 750 | 250 | 0 | 0 | 0 | 1,000 | 1,000 | 0 |
| Return debit | 750 | 0 | 0 | 250 | 0 | 1,000 | 1,000 | 0 |
| Bob credited on A | 750 | 0 | 250 | 0 | 0 | 1,000 | 1,000 | 0 |
| Bob redeemed | 750 | 0 | 0 | 0 | 0 | 750 | 750 | 250 |

The test reads contract reserves and participants' authorized balances and checks them at each checkpoint. Repeated delivery calls return the same transaction references. Each direction produces one source request event, one settlement and one destination credit. Other regression cases exercise direct donations, overlapping updates, missing ciphertext recovery, stale state, delayed finality, budget limits and recovery of uncredited deposits.

## Validation

| Command or check | Observed result |
| --- | --- |
| `npm ls --depth=0` | Passed on Node 24.12.0 and npm 11.6.2. npm also listed extraneous local packages. Existing dependencies and lockfile were retained. |
| `npm run contracts:compile` | Passed with Solidity 0.8.28. The generated ABIs, creation bytecode and runtime artifacts matched the tracked versions. |
| `npm test` | 37 passed across wallet authentication, Engine, educational workflows and dashboard behavior. |
| `npm run test:assets` | 19 passed across contract accounting, cryptography, SDK, relay and both local end-to-end scenarios. |
| `npm run test:gateway` | 5 passed, including the encrypted local route and four offline public preflight cases. |
| `npm run test:robinhood` | 14 passed in the first suite and 7 in the testnet-profile rehearsal. Both use disposable local EVMs, simulated RPC finality and mock tokens. |
| `npx --no-install tsc --noEmit --incremental false` and `npm run lint` | Passed. |
| `npm run build` | Production build passed. The sandbox initially denied the CSS worker's loopback bind. A retry with port permission and the existing Turbopack cache repeated the error. A fresh build cache with the same permission succeeded. |
| Production smoke check | On an isolated local server, docs returned 200, App and both Settings URLs returned the wallet entry screen, and the unauthenticated asset API returned 401. |

The sandbox also denied loopback port allocation on the initial chain-test runs. Those suites passed when allowed to start their disposable local nodes. The new SDK limit test initially stopped at deployment validation because its fixture omitted a deployment ID. Supplying the fixture ID exercised the intended policy boundary. No public transactions were used for validation.

## Public testnet readiness

On 4 December 2026 at 14:23 Central Indonesia Time (UTC+08:00), one read-only preflight observed both directions. The registry and live calls agreed on the EIDs. The endpoints recognized the remote EID and both default message libraries had deployed code and differed from the configured blocked library. Earlier individual provider requests were inconclusive; the utility represents an RPC failure as unknown. [LayerZero deployment registry](https://metadata.layerzero-api.com/v1/metadata) · [LayerZero endpoint and library configuration](https://docs.layerzero.network/v2/deployments/deployed-contracts)

| Local endpoint | EVM chain ID | Endpoint ID | Remote EID | Finalized block checked |
| --- | ---: | ---: | ---: | ---: |
| Robinhood Testnet | 46630 | 40451 | 40161 | 160849896 |
| Ethereum Sepolia | 11155111 | 40161 | 40451 | 12267779 |

Run `npm run bridge:preflight:testnet` to obtain fresh evidence and block hashes. In a Node environment that requires a managed HTTP proxy and system certificate store, the successful invocation used `node --use-env-proxy --use-system-ca scripts/bridge-testnet-preflight.mjs`. A successful command describes LayerZero's endpoint configuration. ZENO's public bridge status is **Unavailable**. There are no verified ZENO peers, application-specific DVNs, executor policy or compatible public bridge vaults. [Public bridge audit and gates](protocol-v2-audit.md#public-bridge-readiness)

## Remaining security and implementation work

- **Financial correctness.** Reserve checks can detect inconsistent public custody observations. They cannot prove hidden issued supply or the remote debit against a dishonest operator. The existing trust model includes the operator, the application host, the selected RPC and the shared-key service. A configurable onchain exposure cap, independent global issuance verification, multiple asset registrations and reviewed migration remain open. The current contract ceiling is fixed.
- **Emergency controls.** Application admission stops new quotes from this service. Valid direct contract calls or already issued calldata can still reach the immutable contracts. An operator outage can delay redemption. The disclosure log contains sensitive relationship metadata and the host administrator can modify it.
- **Engine and keys.** Asset deltas use real BFV arithmetic, followed by a trusted plaintext check and refresh. Tab keys for developer results remain ephemeral. Larger application integer types, persistent recoverable client keys, encrypted selection, reviewed threshold decryption and independent key administration are pending.
- **Verification and quantum resilience.** There is no portable operator-signed V2 execution receipt or cryptographic proof of correctness. EVM signatures and RSA admission remain classical. ML-KEM and ML-DSA are researched here, with no activated experimental suite. A signature would establish operator approval. Independent verification needs a separate construction.
- **Developer and finance expansion.** The SDK remains a typed repository client. A publishable external package, independent-origin authentication, asset-specific unit profiles, broader disclosure policies and atomic multi-asset settlement require further work. [Confidential Swap remains planned](confidential-swap.md).

The next milestone is a versioned, domain-bound state-transition receipt and an independent verifier for local mock settlements. Bind the asset, key epoch, chains, endpoints, request, previous state and ciphertext commitments. Exercise wrong-domain rejection, retries, key migration and recovery before tying a public delivery adapter to credit issuance. Release gates and administrative privileges are detailed in the [engineering audit](protocol-v2-audit.md).

## Files changed

| Area | Files |
| --- | --- |
| Policy, accounting and disclosure | `lib/assets/admission-policy.ts`, `contracts.ts`, `service.ts`, `store.ts`, `types.ts` under `lib/assets/`, and `lib/sdk/assets.ts` |
| App and console | `lib/protocol/capabilities.ts`, `components/assets/asset-workspace.tsx`, `components/assets/operation-form.tsx`, `components/dashboard/account-workspace.tsx`, `components/protocol/overview.tsx`, `components/protocol/shell.tsx`, `app/app/settings/page.tsx`, `app/docs/page.tsx`, `app/page.tsx` |
| Preflight and tests | `package.json`, `scripts/bridge-testnet-preflight.mjs`, and under `tests/`: `bridge-testnet-preflight.test.mjs`, `asset-contracts.test.mjs`, `asset-sdk.test.mjs`, `assets-e2e.test.mjs`, `robinhood-assets-e2e.test.mjs`, `robinhood-transport-fixture.mjs`, `robinhood-transport.test.mjs` |
| Documentation | `README.md`, `docs/asset-recovery.md`, `docs/development/protocol-v2-audit.md`, `docs/development/protocol-v2-report.md`, `docs/development/confidential-swap.md`, `docs/security/post-quantum-architecture.md` |
