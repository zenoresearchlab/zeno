import type { Metadata } from "next";
import Link from "next/link";
import { AnimatedWords } from "@/components/magicui/animated-words";
import { protocolComponents } from "@/lib/protocol-components";
import { backends } from "@/lib/zeno-content";
import { SiteHeader, SiteProvider } from "../site-interactions";
import { SiteFooter } from "../site-footer";
import { DeveloperExample } from "../developer-example";
import { DocumentationContents } from "./documentation-contents";
import styles from "./documentation.module.css";

export const metadata: Metadata = {
  title: "Developer Documentation — ZENO",
  description: "Use ZENO’s experimental BFV evaluator and repository SDK. Trace an encrypted request across two local EVM networks and learn how the recipient retrieves the result.",
};

const workspaceStatus = [
  ["Wallet access", "Implemented", "Sign a single-use challenge in the browser wallet to open an expiring session."],
  ["ZENO Assets", "Mock USDC", "Shield, send and unshield on a verified Robinhood deployment. The two local networks also support Bridge. A trusted operator manages balance disclosure."],
  ["ZENO Engine", "Experimental BFV", "Add, subtract, or multiply two encrypted integers between 0 and 255. Decrypt the result in the originating tab."],
  ["ZENO Gateway", "Local EVM route", "With both development chains and a configured relay running, track verified source and destination events."],
  ["ZENO Contracts", "Local deployments", "Deploy and inspect the encrypted counter and cross-chain receiver on the configured local destination."],
  ["ZENO SDK", "Repository TypeScript client", "Use the same client-side encryption and authenticated endpoints as the dashboard."],
  ["Robinhood Chain", "Independent deployments", "The App checks the selected network’s token, vault and operator configuration before enabling transactions. Mainnet gas requires real ETH."],
  ["ZK proofs and MPC", "Research", "Proof verification and distributed decryption are design objectives."],
];

export default function Documentation() {
  return (
    <SiteProvider>
      <a className="skip-link" href="#main">Skip to content</a>
      <div className={styles.surface}>
        <div className={styles.shell}>
          <SiteHeader currentPage="docs" />
          <main id="main">
            <header className={styles.heading}>
              <div>
                <p className={styles.kicker}>ZENO / DOCUMENTATION</p>
                <h1><AnimatedWords text="Developer guide." /></h1>
                <p>Trace an encrypted request across networks, from the application that creates it to the recipient allowed to read its result.</p>
              </div>
              <div className={styles.quickLinks}>
                <Link className={styles.guideLink} href="/docs/features">Dashboard feature guide</Link>
                <Link href="/app">Open ZENO App</Link>
              </div>
            </header>
            <div className={styles.layout}>
              <aside className={styles.sidebar}><DocumentationContents /></aside>
              <div className={`docs-content ${styles.articleBody}`}>
                <section id="overview">
                  <h2>Confidential interoperability.</h2>
                  <p>ZENO is building a Confidential Interoperability Protocol for applications that exchange protected information across blockchain networks. The developer workspace connects client-side encryption, a BFV evaluator, and a pair of local EVM endpoints.</p>
                  <p><Link href="/app">ZENO App</Link> connects confidential mock USDC to a custody vault on the selected network. Each Robinhood deployment uses its own token and balance ledger. The local pair also supports confidential bridging. <Link href="/dashboard">ZENO Console</Link> gives developers access to the underlying Engine, Gateway, Contracts and SDK.</p>
                  <p>Robinhood Chain is the initial research focus. For example, a financial application on one network could request a calculation over an encrypted position and let a designated recipient on another network read only the permitted result.</p>
                  <div className={styles.note}>
                    <strong>What you can try today</strong>
                    <p>Sign in, encrypt two numbers, and compute directly in the Engine. With the local route configured, you can also follow a wallet-signed request from the source contract to the destination and decrypt the confirmed result in the originating tab. <a href="#product-status">See implementation status</a>.</p>
                  </div>
                </section>
                <section id="architecture">
                  <h2>Four components of the protocol.</h2>
                  <p>The four components share a local developer implementation. The Engine currently supports addition, subtraction, and multiplication. The Gateway coordinates a single local route.</p>
                  {protocolComponents.map(component => (
                    <article className={styles.backend} key={component.name} id={component.name.toLowerCase().replaceAll(" ", "-")}>
                      <h3>{component.name}</h3>
                      <p>{component.description}</p>
                      <ul className={styles.responsibilities}>
                        {component.responsibilities.map(item => <li key={item}>{item}</li>)}
                      </ul>
                    </article>
                  ))}
                </section>
                <section id="cross-chain-messaging">
                  <h2>Cross-chain messaging and execution.</h2>
                  <p>The development route connects source chain 31337 to destination chain 31338. A routed computation passes through four stages.</p>
                  <ol>
                    <li><strong>Encrypt.</strong> The browser encrypts two values and registers their ciphertexts. The signed source transaction commits to the payload and identifies the destination, operation mode, and recipient.</li>
                    <li><strong>Connect.</strong> The local relay checks the confirmed source event against the request. Its operator delivers the message to the configured destination receiver, which checks the message identity and rejects repeats.</li>
                    <li><strong>Compute.</strong> After delivery, the Engine evaluates the selected operation on the ciphertexts. The operator registers the encrypted output’s digest on the destination.</li>
                    <li><strong>Authorize.</strong> Once the registration is confirmed, the signed-in recipient can retrieve the encrypted result. Only the tab holding the corresponding BFV secret key can decrypt it.</li>
                  </ol>
                  <p>The local route requires two reachable development RPCs, deployed endpoints, a configured operator, and a funded source wallet. The Gateway displays its availability before you submit a request.</p>
                </section>
                <section id="cryptography">
                  <h2>Cryptographic foundations.</h2>
                  <p>The Engine uses the BFV scheme in Microsoft SEAL for exact integer arithmetic. Work on zero-knowledge proofs and threshold key custody focuses on verifying computation and distributing trust among participants.</p>
                  {Object.entries(backends).map(([key, backend]) => (
                    <article className={styles.backend} id={`backend-${key}`} key={key}>
                      <span className="backend-acronym">{backend.name}</span>
                      <h3>{backend.fullName}</h3>
                      <p>{backend.description}</p>
                      <p>{backend.example}</p>
                      <p>{backend.assumption}</p>
                    </article>
                  ))}
                </section>
                <section id="trust-assumptions">
                  <h2>Trust assumptions.</h2>
                  <p>The local implementation uses one relay operator, one evaluator, and an ephemeral decryption key held by the recipient’s browser.</p>
                  <article>
                    <h3>Which messages can the destination accept?</h3>
                    <p>The relay checks the source transaction and event against its configured networks and contracts. The destination receiver trusts its designated operator to perform that check. A chain-bound message identifier and a record of accepted identifiers prevent duplicate delivery.</p>
                  </article>
                  <article>
                    <h3>Who checks the computation?</h3>
                    <p>The local route trusts the evaluator to use the registered inputs and requested operation. A SHA-256 digest ties the registered output to specific ciphertext bytes. Independent proof of correct execution remains a research goal.</p>
                  </article>
                  <article>
                    <h3>Who can decrypt a result?</h3>
                    <p>The server checks the authenticated recipient before returning an encrypted result. The separate BFV key stays in memory in the originating tab. Signing out, reloading, or closing that tab discards the key. Distributed custody and key recovery remain research topics.</p>
                  </article>
                  <article>
                    <h3>What stays observable?</h3>
                    <p>Traffic timing, endpoint addresses, message sizes, fees, and public contract events may link activity across networks even when the payload is encrypted. An authorized recipient can retain or share a disclosed result, and the result itself can reveal information about its inputs.</p>
                  </article>
                </section>
                <section id="privacy-policies">
                  <h2>Disclosure policies.</h2>
                  <p>The implemented policy binds each computation to the signed-in wallet that encrypted its inputs. On the local cross-chain route, the source request and destination receiver record that address. Routed results become available after their destination registration is verified.</p>
                  <p>The recipient retrieves the ciphertext through an authenticated request and decrypts it locally. The dashboard records the retrieval time and execution reference. Policies for external recipients and threshold key holders remain under research.</p>
                </section>
                <section id="proposed-sdk">
                  <h2>Repository SDK.</h2>
                  <p>Import the TypeScript client into a browser component in this repository after the user signs in. This example runs a direct BFV calculation. The dashboard’s SDK workspace also includes a local Gateway example with a wallet-signed source transaction.</p>
                  <DeveloperExample />
                  <Link href="/dashboard/sdk">Open SDK workspace</Link>
                </section>
                <section id="playground-guide">
                  <h2>Try an encrypted calculation.</h2>
                  <ol>
                    <li>Connect your wallet on a supported network and sign the authentication challenge.</li>
                    <li>Open Engine and enter 17 and 25. Choose addition.</li>
                    <li>Select <strong>Execute Encrypted Computation</strong>. The browser encrypts both inputs and the server computes on the ciphertexts.</li>
                    <li>Choose <strong>Decrypt Result</strong> in the same tab to read 42. Inspect the execution and its ciphertext references in the other Engine tabs.</li>
                  </ol>
                  <p>A direct Engine request requires an authenticated session and an available evaluator. Only routed requests require the local development chains.</p>
                  <Link className="button button-dark" href="/dashboard/engine">Open Engine</Link>
                </section>
                <section id="product-status">
                  <h2>Implementation status.</h2>
                  <div className="status-table-wrap">
                    <table>
                      <caption>Protocol research and available workspace tools</caption>
                      <thead><tr><th scope="col">Area</th><th scope="col">Status</th><th scope="col">Current scope</th></tr></thead>
                      <tbody>
                        {workspaceStatus.map(([area, status, scope]) => (
                          <tr key={area}><th scope="row">{area}</th><td>{status}</td><td>{scope}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
                <section id="further-reading">
                  <h2>Explore the foundations.</h2>
                  <p>Independent references on the cryptographic techniques discussed in this guide.</p>
                  <ul className="reading-list">
                    <li><a href="https://csrc.nist.gov/projects/pec" target="_blank" rel="noreferrer">NIST · Privacy-Enhancing Cryptography</a></li>
                    <li><a href="https://csrc.nist.gov/projects/pec/threshold" target="_blank" rel="noreferrer">NIST · Multiparty computation and threshold schemes</a></li>
                    <li><a href="https://ethereum.org/zero-knowledge-proofs/" target="_blank" rel="noreferrer">Ethereum.org · Zero-knowledge proofs and trust assumptions</a></li>
                    <li><a href="https://github.com/microsoft/SEAL" target="_blank" rel="noreferrer">Microsoft SEAL · BFV implementation and examples</a></li>
                    <li><a href="https://docs.openzeppelin.com/contracts/5.x/api/crosschain" target="_blank" rel="noreferrer">OpenZeppelin · Receiving cross-chain messages</a></li>
                  </ul>
                </section>
              </div>
            </div>
          </main>
          <SiteFooter />
        </div>
      </div>
    </SiteProvider>
  );
}
