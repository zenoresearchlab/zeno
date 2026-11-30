# ZENO — Adaptive Privacy Infrastructure

Next.js landing page, conceptual documentation, and an educational privacy playground.

## Run locally

Requires Node.js 22.18 or newer (the dependency-free tests use native TypeScript support).

```sh
npm install
npm run dev
```

The homepage is served at `/`, the dashboard at `/app`, the educational playground
at `/app/playground`, and the architecture and developer guide at `/docs`.
The landing page links to the dashboard; the interactive playground is only inside it.

## Current scope

- Adaptive privacy positioning and proposed product ecosystem.
- Interactive FHE, ZKP, and MPC architecture explanations.
- Local plaintext simulations of addition, threshold verification, and a joint average.
- Example trust-policy compatibility checks and output visibility controls.
- Proposed TypeScript SDK example, explicitly marked as illustrative.
- Responsive navigation, contact email preparation, and accessible reduced-motion support.

The SDK, backend execution services, encryption, proof generation, MPC protocols, and on-chain integrations are not implemented. Product labels describe planned or proposed capabilities. The playground does not provide confidentiality, authentication, or cryptographic access control. Its inputs are example values held in React state; the simulation does not send them to an API or persist them.

## Validation

```sh
npm run lint
npx --no-install tsc --noEmit
node --test tests/privacy-demo.test.mjs
npm run build -- --webpack
```

Webpack is available for production verification when sandbox restrictions prevent Turbopack's CSS worker from binding a local port. The default build script and existing Next.js configuration are preserved.

The logic tests cover backend recommendations, arithmetic and threshold boundaries, incompatible trust policies, invalid or missing inputs, and permitted numeric limits.

## Main implementation files

- `app/page.tsx`: landing-page narrative and section structure.
- `app/privacy-architecture.tsx`: interactive proposed execution architecture.
- `app/privacy-playground.tsx`: educational configuration and result interface.
- `lib/privacy-demo.ts`: pure simulation logic and compatibility checks.
- `lib/zeno-content.ts`: shared backend descriptions, product status, use cases, and proposed SDK example.
- `app/docs/page.tsx`: current implementation scope and conceptual developer documentation.
- `app/site-interactions.tsx`: responsive navigation and contact email preparation.
- `app/landing.module.css`: responsive landing layout and hero animation.
- `app/globals.css`: shared controls, focus states, and reduced-motion styles.
- `app/layout.tsx`: SEO and social metadata.

The homepage uses an original generated concept rendering of the Zeno engine. Credits for the existing photographs are in `public/images/CREDITS.md`.

## Application dashboard

Open `/app` for the local development workspace. The landing page remains at `/`.
Dashboard routes include Overview, Privacy Engine, Compute, Proofs, Execution Receipts,
Assets, Payments, Markets, Private AI, Playground, API Keys, Documentation, and
Network/Security/Preferences settings. The dashboard has its own light/dark theme,
collapsible sidebar, mobile drawer, search, notifications, and injected-wallet menu.

Policies, job metadata, and simulation receipts persist in browser local storage.
Simulation input values and arithmetic results are not persisted or exported in receipts.
The schema parser rejects malformed records and omits unknown fields; interrupted jobs
are restored as cancelled. This is a local workspace, not a multi-user backend.

The network module uses Robinhood's documented mainnet and testnet configuration.
The public RPC is checked using its chain ID before reading a latest block or public
native balance. EIP-6963/EIP-1193 browser wallets are supported without additional
packages. The app can request account connection or a network switch; no transaction
or signature request is implemented. Public RPCs can be unavailable or rate limited.

Real FHE encryption/execution, proof generation, MPC execution, operator attestations,
authenticated asset-state proofs, API keys, on-chain policy registration, and all
financial execution remain unavailable. The protected computation adapter contract
accepts ciphertext bytes, not sensitive plaintext or decryption secrets. Receipt
checksums are SHA-256 metadata integrity checks, not signatures or proof of execution.

Run `node tests/run-dashboard-tests.mjs` to compile the pure dashboard modules into
an isolated temporary directory and test arithmetic, cancellation, policy constraints,
artifact integrity, storage restoration, and RPC identity checks. No dependencies
are installed by this test runner.
