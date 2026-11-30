import type { Metadata } from "next";
import Link from "next/link";
import { AnimatedWords } from "@/components/magicui/animated-words";
import { backends } from "@/lib/zeno-content";
import { SiteHeader, SiteProvider } from "../site-interactions";
import { SiteFooter } from "../site-footer";
import { DeveloperExample } from "../developer-example";
import { DocumentationContents } from "./documentation-contents";
import styles from "./documentation.module.css";

export const metadata: Metadata = {
  title: "Documentation — ZENO Adaptive Privacy Infrastructure",
  description: "Learn how to use the ZENO workspace, try local privacy simulations, and explore the proposed cryptographic architecture.",
};

const productStatus = [
  ["ZENO Engine", "Save policies and check which backend fits a workload.", "Cryptographic enforcement of policies"],
  ["ZENO Compute", "Run local calculations with example integers.", "Computation on encrypted inputs"],
  ["ZENO Proof", "Simulate a threshold check and export its public signals.", "Zero-knowledge proof generation and verification"],
  ["Execution Receipts", "Inspect and export simulation records and check their SHA-256 digests.", "Attested or cryptographically verified execution"],
  ["Privacy Playground", "Try addition, threshold checks, and joint averages with example data.", "Cryptographic execution of these examples"],
  ["Confidential finance", "Read a public ETH balance, prepare local drafts, and explore auction stages.", "Confidential asset transfers, payments, and auctions"],
  ["ZENO Intelligence", "Explore requirements for inference, analytics, and agents.", "Private model execution"],
  ["ZENO SDK", "Read an illustrative TypeScript example.", "An installable SDK and an authenticated execution API"],
];

export default function Documentation() {
  return <SiteProvider>
    <a className="skip-link" href="#main">Skip to content</a>
    <div className={styles.surface}>
      <div className={styles.shell}>
        <SiteHeader currentPage="docs" />
        <main id="main">
          <header className={styles.heading}>
            <div>
              <p className={styles.kicker}>ZENO / DOCUMENTATION</p>
              <h1><AnimatedWords text="Developer guide." /></h1>
              <p>Learn how to use the workspace, compare cryptographic backends, and try a local privacy simulation.</p>
            </div>
            <div className={styles.quickLinks}>
              <Link className={styles.guideLink} href="/docs/features">Dashboard feature guide</Link>
              <Link href="/app/playground">Open playground</Link>
            </div>
          </header>
          <div className={styles.layout}>
            <aside className={styles.sidebar}><DocumentationContents /></aside>
            <div className={`docs-content ${styles.articleBody}`}>
                <section id="overview">
                  <h2>Privacy as an application requirement.</h2>
                  <p>ZENO is building toward an adaptive privacy infrastructure for developers, applications, enterprises, and autonomous agents. The proposed engine would help express confidentiality, verification, and disclosure requirements through a consistent interface.</p>
                  <div className={styles.note}>
                    <strong>Available in the dashboard</strong>
                    <p>You can save a policy, run an example calculation, and export a receipt. Simulations process example values in plaintext in your browser. <a href="#product-status">View product status</a> for the scope of each tool.</p>
                  </div>
                </section>
                <section id="architecture"><h2>A policy-led execution layer.</h2><p>The intended flow is Application → ZENO SDK &amp; API → Privacy Policy Engine → Cryptographic Backend → Confidential Output.</p><ol><li><strong>Define:</strong> describe the computation or verification statement, authorized output recipients, and acceptable trust assumptions.</li><li><strong>Protect:</strong> prepare inputs with the mechanism required by the selected backend. Encryption, proof witnesses, and MPC input sharing have different requirements.</li><li><strong>Execute:</strong> route a supported workload to a compatible environment. Incompatible policies should cause a refusal, rather than weaker guarantees.</li><li><strong>Control:</strong> deliver output according to a defined disclosure policy and the backend&apos;s capabilities.</li></ol><p>Backend routing would need to consider functionality, security policies, computational complexity, and performance constraints. Secure composition, key management, and interoperability require explicit design and review.</p></section>
                <section id="cryptography"><h2>Different tools. Distinct guarantees.</h2>{Object.entries(backends).map(([key, backend]) => <article className={styles.backend} id={`backend-${key}`} key={key}><span className="backend-acronym">{backend.name}</span><h3>{backend.fullName}</h3><p>{backend.description}</p><p><strong>Example:</strong> {backend.example}</p><p><strong>Design considerations:</strong> {backend.assumption}</p></article>)}<p>These techniques can complement each other. None makes an application secure merely by being selected. Access controls, implementation security, metadata, and information disclosed by outputs remain part of the threat model.</p></section>
                <section id="privacy-policies"><h2>Make the assumptions explicit.</h2><p>A proposed privacy policy should specify which data must remain confidential, who may learn each output, and which parties are trusted. Policies must be checked against the selected operation and backend capabilities.</p><p>The educational playground demonstrates two simplified trust requirements: an individual input holder or authority is permitted, or distributed participants are required. Its FHE and threshold examples use the former assumption. Only the joint-average example is compatible with the distributed-participant setting.</p><p>This is a teaching rule for these examples, not a universal limitation of FHE or ZKP. Real protocols can combine techniques, including threshold decryption, with separately defined guarantees.</p><p>Output disclosure is illustrated by a public-result setting or an authorized-recipient setting. Hiding a value in the interface does not secure it; real enforcement would require appropriate cryptography and authorization.</p></section>
                <section id="proposed-sdk"><h2>A proposed developer experience.</h2><p>The following TypeScript sketch illustrates the intended API shape. The package, input protection flow, backend selection, keys, credentials, and execution service are not implemented here. There is no SDK installation command or live API endpoint.</p><DeveloperExample /><p>Before a real integration, an application would need a defined threat model, supported-operation specification, input protection and key lifecycle, backend configuration, and tested disclosure controls. On-chain and off-chain integration are exploration areas.</p></section>
                <section id="playground-guide"><h2>Try the educational playground.</h2><ol><li>Select addition, threshold verification, or a joint average.</li><li>Enter example numbers between −1,000,000 and 1,000,000. For threshold verification, the condition is whether the first value is greater than or equal to the public threshold.</li><li>Choose the trust requirement and whether the output may be public.</li><li>Read the suggested backend and its assumptions. An incompatible example route is blocked.</li><li>Run the simulation. Reveal an example result if the recipient-only setting is selected. Changing any input or policy clears the previous result.</li></ol><p>All three examples use ordinary JavaScript arithmetic. Inputs are processed in this browser without an application request to an execution backend, and are not saved by the playground. No encryption, proof generation, actual authorization, or multi-party protocol occurs.</p><Link className="button button-dark" href="/app/playground">Explore Playground</Link></section>
                <section id="product-status">
                  <h2>Product status.</h2>
                  <div className="status-table-wrap">
                    <table>
                      <caption>Current workspace capabilities and development plans</caption>
                      <thead><tr><th scope="col">Product</th><th scope="col">Available today</th><th scope="col">Proposed capability</th></tr></thead>
                      <tbody>
                        {productStatus.map(([product, available, proposed]) => (
                          <tr key={product}><th scope="row">{product}</th><td>{available}</td><td>{proposed}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
                <section id="further-reading"><h2>Explore the foundations.</h2><p>Independent introductions to the underlying technologies. These references describe cryptographic techniques, not implementations or partnerships with ZENO.</p><ul className="reading-list"><li><a href="https://csrc.nist.gov/projects/pec" target="_blank" rel="noreferrer">NIST: Privacy-Enhancing Cryptography</a></li><li><a href="https://csrc.nist.gov/projects/pec/threshold" target="_blank" rel="noreferrer">NIST: Multiparty computation and threshold schemes</a></li><li><a href="https://ethereum.org/zero-knowledge-proofs/" target="_blank" rel="noreferrer">Ethereum.org: Zero-knowledge proofs and trust assumptions</a></li><li><a href="https://docs.zama.org/tfhe-rs/get-started" target="_blank" rel="noreferrer">Zama: Introduction to TFHE-rs</a></li></ul></section>
            </div>
          </div>
        </main>
        <SiteFooter />
      </div>
    </div>
  </SiteProvider>;
}
