import Link from "next/link";
import type { ReactNode } from "react";
import { ZenoLogo } from "@/app/zeno-logo";
import styles from "./wallet-access.module.css";

const plate = "M114 171 119 165 249 100 263 100 381 159 381 166 247 233 233 233 119 176Z";
const frontEdge = "M114 171 119 176 233 233 247 233 381 166V178L247 245H233L119 188 114 183Z";
const leftFace = "M114 171 119 176 233 233V245L119 188 114 183Z";
const topPlane = "matrix(.86 -.43 .86 .43 120 170)";
const routeLeft = "M13 286H65L108 264H134L164 249";
const routeRight = "M344 191 383 171H416L452 153H491";

function AccessDiagram() {
  return <div className={styles.diagram} aria-hidden="true">
    <svg viewBox="0 0 500 400" fill="none" strokeLinejoin="round" strokeLinecap="round">
      <defs>
        <linearGradient id="zeno-access-metal" x1="0" y1="0" x2="1" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor="#fafaf3" /><stop offset=".53" stopColor="#eeefe6" /><stop offset="1" stopColor="#e2e4d7" />
        </linearGradient>
        <linearGradient id="zeno-access-core" x1="0" y1="0" x2="1" y2=".4" gradientUnits="objectBoundingBox">
          <stop stopColor="#dfba1f" /><stop offset=".42" stopColor="#ffda29" /><stop offset="1" stopColor="#ffe66b" />
        </linearGradient>
      </defs>

      <g stroke="#a7ad9c">
        <path d={routeLeft} /><path d="M28 299h40l48-24h21l34-17" />
        <path d={routeRight} /><path d="m349 201 45-22h27l31-16h28" />
        <circle cx="10" cy="286" r="3" /><circle cx="494" cy="153" r="3" />
      </g>
      <g className={styles.signal} stroke="#8c7718" strokeWidth="1.6" strokeDasharray="8 181">
        <path d={routeLeft} pathLength="189" /><path d={routeRight} pathLength="189" />
      </g>

      <g stroke="#a7ad9c" strokeDasharray="2 6">
        <path d="M119 144v127m137-205v137m124-72v126m-140-35v100" />
      </g>
      <g transform="translate(0 96)">
        <path d={frontEdge} fill="#c8cbbe" stroke="#51564c" />
        <path d={leftFace} fill="#dadccf" stroke="#51564c" />
        <path d={plate} fill="url(#zeno-access-metal)" stroke="#40453d" />
        <g transform={topPlane} stroke="#93978a" strokeWidth="1.2">
          <rect x="6" y="6" width="141" height="120" rx="4" />
          <rect x="13" y="14" width="128" height="103" rx="3" strokeDasharray="2 4" />
        </g>
        <path d="m264 234 27-13m6-3 27-13m6-3 27-13" stroke="#73796a" strokeWidth="2" />
      </g>

      <g className={styles.coreModule}>
        <path d={frontEdge} fill="#dfb52b" stroke="#8b7425" />
        <path d={leftFace} fill="#bf941f" stroke="#8b7425" />
        <path d={plate} fill="url(#zeno-access-core)" stroke="#746121" />
        <g transform={topPlane} stroke="#a28825">
          <rect x="6" y="6" width="141" height="120" rx="4" />
          <path d="M17 32h31l9 9h27m46 54h-19l-12-12H72M21 96h26l11-11h18" />
          <path d="M112 18h23m-17 5h17m-10 5h10" strokeWidth="2" />
        </g>
        <path d="m258 233 9-4.5m5-2.5 9-4.5m5-2.5 9-4.5m5-2.5 9-4.5" stroke="#76621b" strokeWidth="3" />
      </g>

      <g className={styles.topModule}>
        <path d={frontEdge} fill="#d0d3c5" stroke="#51564c" />
        <path d={leftFace} fill="#e2e4d7" stroke="#51564c" />
        <path d={plate} fill="url(#zeno-access-metal)" stroke="#40453d" />
        <g transform={topPlane}>
          <rect x="6" y="6" width="141" height="120" rx="5" stroke="#8a9082" />
          <g stroke="#8a9082" strokeWidth="1.3">
            <path d="M15 25h19l10 10v11h13M16 32h13l9 9v11h19M16 39h9l8 8v11h22" />
            <path d="M95 78h15l10 10h18m-43-4h12l11 11h20m-43-5h10l12 12h21" />
            <path d="M74 34V24l8-8h16m-18 18v-8l6-6h12M65 90v11l-9 9H41m30-20v14l-11 11H41" />
          </g>
          <g fill="#dddfd2" stroke="#676e60">
            <circle cx="15" cy="14" r="2.4" /><circle cx="137" cy="14" r="2.4" />
            <circle cx="15" cy="117" r="2.4" /><circle cx="137" cy="117" r="2.4" />
            <rect x="50" y="36" width="55" height="55" rx="6" />
          </g>
          <rect x="55" y="41" width="45" height="45" rx="4" fill="#292d24" stroke="#51564c" />
          <path d="M64 52h27v5L71 71h20v5H64v-5l20-14H64Z" fill="var(--zeno-accent)" />
          <path d="M112 22h18m-13 5h13m-8 5h8" stroke="#7b8273" strokeWidth="2" />
        </g>
        <path d="m132 185 32 16m5 2.5 9 4.5m5 2.5 9 4.5" stroke="#747a6c" strokeWidth="2.3" />
        <path d="m327 199 15-7.5" stroke="#8c7718" strokeWidth="2.3" />
      </g>
    </svg>
  </div>;
}

export function EntryFrame({ children }: { children: ReactNode }) {
  return (
    <main className={styles.entry}>
      <header className={styles.header}>
        <Link href="/" aria-label="ZENO home" className={styles.brand}><ZenoLogo /></Link>
        <Link href="/docs" className={styles.docs}>
          Documentation
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3 13 12.5 3.5m-7 0h7v7" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </Link>
      </header>
      <div className={styles.body}>
        <section className={styles.form} aria-labelledby="zeno-access-title">
          <p className={styles.eyebrow}>Confidential Interoperability Protocol</p>
          <h1 id="zeno-access-title">Enter the <span>confidential layer<span className={styles.period}>.</span></span></h1>
          <p className={styles.lede}>Connect your wallet to access encrypted computation, confidential cross-chain communication, and programmable smart contract infrastructure.</p>
          {children}
        </section>
        <AccessDiagram />
      </div>
    </main>
  );
}
