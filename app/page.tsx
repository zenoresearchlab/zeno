import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/dashboard/ui";
import { AnimatedWords } from "@/components/magicui/animated-words";
import { ScrollProgress } from "@/components/magicui/scroll-progress";
import { protocolComponents } from "@/lib/protocol-components";
import { ComputationComparison, NetworkTopology, ProtocolFlow } from "./confidentiality-diagrams";
import { DeveloperExample } from "./developer-example";
import { EngineModel } from "./engine-model";
import { GitHubLink } from "./github-link";
import { HeroContractAddress } from "./hero-contract-address";
import { HeroWord } from "./hero-word";
import { applications, capabilities, foundations, stages } from "./landing-content";
import { LandingParallax } from "./landing-parallax";
import { SiteFooter } from "./site-footer";
import { SiteHeader, SiteProvider } from "./site-interactions";
import styles from "./landing.module.css";

function Eyebrow({ children }: { children: string }) {
  return <p className={styles.eyebrow}><span aria-hidden="true" />{children}</p>;
}

function SectionHeading({ id, label, title, children }: {
  id: string;
  label: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className={styles.sectionHeading}>
      <Eyebrow>{label}</Eyebrow>
      <h2 id={id}><AnimatedWords text={title} effect="lift" /></h2>
      {children && <div className={styles.sectionIntro}>{children}</div>}
    </header>
  );
}

export default function Home() {
  return (
    <SiteProvider>
      <a className="skip-link" href="#main">Skip to content</a>
      <ScrollProgress aria-hidden="true" />
      <div className={styles.canvas}>
        <div className={styles.shell} id="top">
          <SiteHeader />
          <LandingParallax>
            <section className={styles.hero} aria-labelledby="hero-title">
              <div className={styles.heroCopy}>
                <Eyebrow>The Confidential Interoperability Protocol</Eyebrow>
                <h1 id="hero-title" className={styles.headline}>
                  <AnimatedWords text="Connect everything." effect="lift" onLoad />{" "}
                  <AnimatedWords text="Reveal only what's" effect="lift" onLoad />{" "}
                  <em><HeroWord>necessary.</HeroWord></em>
                </h1>
                <p className={styles.lede}>Sign in with your wallet to calculate on encrypted numbers in ZENO Console. Only your browser tab can open the answer. For confidential mock USDC transfers, check the Robinhood Testnet installation in ZENO Assets.</p>
                <div className={styles.actions}>
                  <Link className={`${styles.button} ${styles.primary}`} href="/dashboard/engine">Try encrypted computation</Link>
                  <Link className={`${styles.button} ${styles.outline}`} href="/app">Open ZENO Assets</Link>
                </div>
                <HeroContractAddress />
                <p className={styles.support}>The first public ecosystem for ZENO Assets is <span className={styles.chainName}>Robinhood Chain.</span></p>
              </div>
              <EngineModel />
              <dl className={styles.principles} aria-label="Protocol capabilities">
                <div><dt><Icon name="network" />Connect</dt><dd>Route messages between two local chains</dd></div>
                <div><dt><Icon name="engine" />Compute</dt><dd>Calculate with encrypted integers</dd></div>
                <div><dt><Icon name="keys" />Protect</dt><dd>Grant read access to one transfer</dd></div>
              </dl>
            </section>

            <section className={styles.section} id="problem" aria-labelledby="problem-title">
              <SectionHeading id="problem-title" label="The missing layer" title="Blockchains are connected. Confidentiality is not.">
                <p>A contract on one chain can act on a message from another. What happens to a sealed bid when its value appears in that message?</p>
              </SectionHeading>
              <div className={styles.problemGrid}>
                <div className={styles.challenges}>
                  <article><h3>Fragmented Execution</h3><p>Each chain maintains its own state and reaches finality on its own schedule. An application spanning two chains needs to establish which source event the destination can act on.</p></article>
                  <article><h3>Information Exposure</h3><p>A public message or contract call can reveal a bid, a balance, or a trading position. Observers can follow those details across networks.</p></article>
                </div>
                <ComputationComparison />
              </div>
              <p className={styles.statement}>Connectivity should not come at the cost of confidentiality.</p>
            </section>

            <section className={`${styles.section} ${styles.protocol}`} id="protocol" aria-labelledby="protocol-title">
              <SectionHeading id="protocol-title" label="The ZENO protocol" title="A confidential layer for a connected world.">
                <p>ZENO Console gives developers access to the Engine and Gateway. ZENO Assets uses encrypted balances and wallet permissions to settle transfers and share selected amounts.</p>
              </SectionHeading>
              <div className={styles.capabilities}>
                {capabilities.map(item => <article key={item.title}>
                  <Icon name={item.icon} /><h3>{item.title}</h3><p>{item.text}</p>
                </article>)}
              </div>
              <p className={styles.statement}>Interoperability without sacrificing confidentiality.</p>
            </section>

            <section className={styles.section} id="mechanism" aria-labelledby="mechanism-title">
              <SectionHeading id="mechanism-title" label="Protocol mechanism" title="Follow an encrypted calculation.">
                <p>The Gateway carries a compute request from local chain 31337 to 31338. The Engine evaluates it off-chain, and the relay records a digest of the encrypted result on the destination chain.</p>
              </SectionHeading>
              <ProtocolFlow />
              <ol className={styles.steps}>
                {stages.map((stage, i) => <li key={stage.title}>
                  <span className={styles.stageNumber} aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
                  <h3>{stage.title}</h3><p>{stage.text}</p>
                </li>)}
              </ol>
              <aside className={styles.trustNote}>
                <h3>What must be trusted?</h3>
                <div>
                  <p>The receiver trusts the relay to check the source event, and the wallet relies on the Engine to run the requested calculation. Observers can still see which addresses communicated and when.</p>
                  <Link className={styles.textLink} href="/docs/security#actors">Read the trust assumptions</Link>
                </div>
              </aside>
            </section>

            <section className={styles.section} id="technology" aria-labelledby="architecture-title">
              <SectionHeading id="architecture-title" label="Under the protocol" title="Four components. One confidentiality layer.">
                <p>The SDK connects the wallet to the Engine and Gateway. Contracts record message delivery and changes to asset balances. Distributed key custody and post-quantum authentication are research goals.</p>
              </SectionHeading>
              <div className={styles.components}>
                {protocolComponents.map(component => <article key={component.name}>
                  <h3><Link href={component.docs}>{component.name}</Link></h3>
                  <p>{component.description}</p>
                  <ul>{component.responsibilities.map(role => <li key={role}>{role}</li>)}</ul>
                </article>)}
              </div>
            </section>

            <section className={styles.section} id="foundations" aria-labelledby="foundations-title">
              <SectionHeading id="foundations-title" label="Built on cryptography" title="Confidentiality through computation.">
                <p>When you encrypt inputs in the Engine, your browser tab creates a key. Open the result in that tab before reloading. The hosted Console keeps the inputs and result for up to 24 hours.</p>
                <Link className={styles.textLink} href="/docs/status">See implementation status</Link>
              </SectionHeading>
              <dl className={styles.primitives}>
                {foundations.map(item => <div key={item.title}>
                  <dt><span className={styles.abbreviation}>{item.action}</span><Link href={item.href}>{item.title}</Link></dt>
                  <dd>{item.role}</dd><dd className={styles.status}>{item.status}</dd>
                </div>)}
              </dl>
            </section>

            <section className={styles.section} id="solutions" aria-labelledby="solutions-title">
              <SectionHeading id="solutions-title" label="Applications" title="Confidential assets and financial prototypes.">
                <p>With mock USDC, deposits and withdrawals show their amounts onchain. For a confidential transfer, the trusted asset key service can read the amount and release it to participants and authorized readers.</p>
                <Link className={styles.textLink} href="/app">Explore ZENO Assets</Link>
              </SectionHeading>
              <div className={styles.applications}>
                {applications.map(item => <article key={item.title}><h3>{item.title}</h3><p>{item.text}</p></article>)}
              </div>
            </section>

            <section className={styles.section} id="developers" aria-labelledby="developers-title">
              <div className={styles.featureGrid}>
                <div className={styles.featureCopy}>
                  <Eyebrow>Build with ZENO</Eyebrow>
                  <h2 id="developers-title"><AnimatedWords text="Call the Engine from your browser." effect="lift" /></h2>
                  <p className={styles.bodyCopy}>After wallet sign-in, the TypeScript SDK can call the Engine directly. This addition runs off-chain in a single wallet session.</p>
                  <div className={styles.actions}>
                    <Link className={`${styles.button} ${styles.primary}`} href="/docs/developers/sdk">Developer Documentation</Link>
                    <GitHubLink className={`${styles.button} ${styles.outline}`} label="Explore GitHub" />
                  </div>
                </div>
                <div className={styles.codePanel}><DeveloperExample /></div>
              </div>
            </section>

            <section className={`${styles.section} ${styles.featureGrid}`} id="ecosystem" aria-labelledby="ecosystem-title">
              <div className={styles.featureCopy}>
                <Eyebrow>Network support</Eyebrow>
                <h2 id="ecosystem-title"><AnimatedWords text="ZENO Assets on Robinhood Chain." effect="lift" /></h2>
                <p className={styles.bodyCopy}>Choose Robinhood Testnet in the public App to check the mock USDC trial. Shield, Send and Unshield require a verified vault and an active operator on chain 46630. The operator’s key service can read amounts.</p>
                <p className={styles.bodyCopy}>The bridge connects the two local development chains. The separate native USDG workspace on Robinhood Mainnet enables deposits after it verifies a released vault and its proof verifier.</p>
                <Link className={styles.textLink} href="/docs/status">Check deployment status</Link>
              </div>
              <NetworkTopology />
            </section>

            <section className={`${styles.section} ${styles.vision}`} id="vision" aria-labelledby="vision-title">
              <SectionHeading id="vision-title" label="The future of interoperability" title="Open networks. Confidential information.">
                <p>Anyone should be able to inspect an application’s rules. Applying those rules across chains should still leave room for a private bid, a protected balance, or an audit shared only with its intended reader.</p>
              </SectionHeading>
              <p className={styles.statement}>A connected world should not be an exposed world.</p>
            </section>

            <section className={styles.closing} data-parallax="closing" aria-labelledby="cta-title">
              <div>
                <h2 id="cta-title"><AnimatedWords text="Confidentiality without boundaries." effect="lift" /></h2>
                <p>Explore the workspace and the protocol design for confidential communication and computation across blockchains.</p>
              </div>
              <div className={styles.actions}>
                <Link className={`${styles.button} ${styles.dark}`} href="/app">Open ZENO App</Link>
                <Link className={`${styles.button} ${styles.outline}`} href="/docs">Read Documentation</Link>
              </div>
            </section>
          </LandingParallax>
          <SiteFooter />
        </div>
      </div>
    </SiteProvider>
  );
}
