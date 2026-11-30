import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/dashboard/ui";
import { AnimatedWords } from "@/components/magicui/animated-words";
import { AuroraText } from "@/components/magicui/aurora-text";
import { ScrollProgress } from "@/components/magicui/scroll-progress";
import { backends, useCases, type Backend } from "@/lib/zeno-content";
import { DeveloperExample } from "./developer-example";
import { EngineModel } from "./engine-model";
import { Reveal } from "./motion-effects";
import { ProtocolCards } from "./protocol-cards";
import { PrivacyArchitecture } from "./privacy-architecture";
import { SiteFooter } from "./site-footer";
import { SiteHeader, SiteProvider } from "./site-interactions";
import styles from "./landing.module.css";

const caseIcons = { finance: "markets", intelligence: "ai", agents: "network" } as const;

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className={styles.eyebrow}><span aria-hidden="true" />{children}</p>;
}

function SectionHeading({ label, title, id, children }: {
  label: string;
  title: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.sectionHeading}>
      <div><Eyebrow>{label}</Eyebrow><h2 id={id}><AnimatedWords text={title} /></h2></div>
      <p className={styles.sectionIntro}>{children}</p>
    </div>
  );
}

function FoundationMark({ kind }: { kind: Backend }) {
  // The three marks mirror the layers, checks and participants in each technique.
  return (
    <svg className={styles.foundationMark} viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      {kind === "fhe" && <path d="m22 4 18 10-18 10L4 14z M4 21l18 10 18-10 M4 28l18 10 18-10" />}
      {kind === "zkp" && <>{[18, 13, 8, 3].map(r => <circle key={r} cx="22" cy="22" r={r} />)}</>}
      {kind === "mpc" && <><path d="m13 22 9-14 9 14-9 14z" /><circle cx="22" cy="9" r="5.5" /><circle cx="10" cy="31" r="5.5" /><circle cx="34" cy="31" r="5.5" /><path d="m19 13-7 13m13-13 7 13m-16 5h12" /></>}
    </svg>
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
          <main id="main">
            <section className={styles.hero} aria-labelledby="hero-title">
              <div className={styles.heroCopy}>
                <Eyebrow>Adaptive privacy infrastructure</Eyebrow>
                <h1 id="hero-title" className={styles.headline}>
                  <AnimatedWords text="Privacy," by="character" onLoad />{" "}
                  <em><AuroraText colors={["#22251d", "#494d32", "#8a6b10", "#34362c", "#20211b"]}>programmed.</AuroraText></em>
                </h1>
                <p className={styles.lede}>Zeno is building a privacy engine for developers. Compute on sensitive data, verify results, and choose what to reveal.</p>
                <div className={styles.actions}>
                  <Link className={`${styles.button} ${styles.primary}`} href="/app"><Icon name="overview" />Open dashboard</Link>
                  <Link className={`${styles.button} ${styles.outline}`} href="/docs"><Icon name="docs" />Read the docs</Link>
                </div>
              </div>
              <EngineModel />
            </section>

            <nav className={styles.foundations} aria-label="Cryptographic foundations">
              <p>Cryptographic<br /> foundations</p>
              {(Object.keys(backends) as Backend[]).map(key => (
                <Link key={key} href={`/docs#backend-${key}`}>
                  <FoundationMark kind={key} />
                  <span><strong>{backends[key].name}</strong><small>{backends[key].fullName}</small></span>
                </Link>
              ))}
            </nav>

            <section className={styles.section} id="protocol" aria-labelledby="protocol-title">
              <SectionHeading label="The protocol" title="Decide what stays private." id="protocol-title">Try a local simulation. Choose two sample values, test their total against a threshold, then decide who can see the result.</SectionHeading>
              <ProtocolCards />
            </section>

            <section className={styles.section} id="technology" aria-labelledby="engine-title">
              <SectionHeading label="The Zeno engine" title="Follow a workload." id="engine-title">Choose a cryptographic backend to see how a workload moves through the proposed engine and which trust assumptions apply.</SectionHeading>
              <PrivacyArchitecture />
            </section>

            <section className={`${styles.section} ${styles.solutions}`} id="solutions" aria-labelledby="solutions-title">
              <Reveal className={styles.solutionsIntro}>
                <Eyebrow>Applications</Eyebrow>
                <h2 id="solutions-title"><AnimatedWords text="Where privacy matters." /></h2>
                <p>Three areas we’re exploring for applications that work with sensitive inputs.</p>
              </Reveal>
              <div className={styles.caseList}>
                {useCases.filter(item => item.symbol in caseIcons).map((item, index) => (
                  <Reveal key={item.name} as="article" className={styles.case} delay={index * 0.05}>
                    <Icon name={caseIcons[item.symbol as keyof typeof caseIcons]} />
                    <div><h3>{item.name}</h3><p>{item.text}</p></div>
                  </Reveal>
                ))}
              </div>
            </section>

            <section className={`${styles.section} ${styles.developers}`} id="developers" aria-labelledby="developers-title">
              <Reveal>
                <Eyebrow>Developer toolkit</Eyebrow>
                <h2 id="developers-title"><AnimatedWords text="Express privacy in code." /></h2>
                <p>Explore a proposed TypeScript interface for defining a computation, choosing a privacy policy, and controlling who can see the output.</p>
                <Link className={`${styles.button} ${styles.outline}`} href="/docs#proposed-sdk"><Icon name="docs" />Developer guide</Link>
              </Reveal>
              <Reveal className={styles.codePanel}><DeveloperExample /></Reveal>
            </section>

            <section className={styles.closing} aria-labelledby="cta-title">
              <div>
                <Eyebrow>Development preview</Eyebrow>
                <h2 id="cta-title"><AnimatedWords text="Try a private workflow." /></h2>
                <p>Explore policies and run a local simulation in the Zeno dashboard.</p>
              </div>
              <Link className={`${styles.button} ${styles.dark}`} href="/app"><Icon name="overview" />Open dashboard</Link>
            </section>
          </main>
          <SiteFooter />
        </div>
      </div>
    </SiteProvider>
  );
}
