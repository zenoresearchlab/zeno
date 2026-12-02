"use client";

import { useId, useRef, useState } from "react";
import { useInView } from "motion/react";
import { backends, type Backend } from "@/lib/zeno-content";
import styles from "./privacy-architecture.module.css";

const stages = [
  { name: "Application", detail: "Your workload", path: "M4 5h16v14H4z M4 9h16 M8 7h.1 M11 7h.1" },
  { name: "SDK & API", detail: "ZENO interface", path: "m7.5 8-4 4 4 4 M16.5 8l4 4-4 4 M14 5l-4 14" },
  { name: "Policy engine", detail: "Privacy requirements", path: "M6 6h12v12H6z M9 3v3m6-3v3 M9 18v3m6-3v3 M3 9h3m-3 6h3 M18 9h3m-3 6h3 M10 10h4v4h-4z" },
  { name: "Backend", detail: "", path: "" },
  { name: "Output", detail: "Controlled disclosure", path: "m4 7 8-4 8 4-8 4z M4 12l8 4 8-4 M4 17l8 4 8-4" },
] as const;

const backendKeys = Object.keys(backends) as Backend[];

export function PrivacyArchitecture() {
  const detailsId = useId();
  const flowRef = useRef<HTMLOListElement>(null);
  const flowVisible = useInView(flowRef, { once: true, amount: 0.25 });
  const [selected, setSelected] = useState<Backend>("fhe");
  const backend = backends[selected];

  return (
    <figure className={styles.explorer} aria-label="Proposed privacy execution architecture">
      <div className={styles.board}>
        <div className={styles.toolbar}>
          <p className={styles.boardTitle}>
            <span className={styles.boardMark} aria-hidden="true" />
            Proposed execution flow
          </p>
          <div className={styles.switcher} role="group" aria-label="Explore cryptographic backends">
            {backendKeys.map((key) => (
              <button
                type="button"
                key={key}
                aria-pressed={selected === key}
                aria-controls={detailsId}
                onClick={() => setSelected(key)}
              >
                {backends[key].name}
              </button>
            ))}
          </div>
        </div>
        <ol ref={flowRef} className={styles.flow} data-visible={flowVisible} data-parallax="architecture" aria-label="Proposed execution stages">
          {stages.map((stage, index) => (
            <li key={stage.name} className={styles.stage}>
              <div className={styles.device} data-policy={stage.name === "Policy engine" || undefined}>
                {stage.path ? (
                  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d={stage.path} />
                  </svg>
                ) : <span key={selected} className={styles.backendCode}>{backend.name}</span>}
              </div>
              <div className={styles.stageLabel}>
                <strong>{stage.name}</strong>
                <span>{stage.detail || backend.title}</span>
              </div>
              {index < stages.length - 1 && <span key={selected} className={styles.wire} aria-hidden="true" />}
            </li>
          ))}
        </ol>
      </div>
      <figcaption id={detailsId} className={styles.details} aria-live="polite" aria-atomic="true">
        <div className={styles.detailsGrid} key={selected}>
          <div>
            <h3>{backend.fullName}</h3>
            <p>{backend.description}</p>
          </div>
          <div className={styles.assumptions}>
            <strong>Trust assumptions</strong>
            <p>{backend.assumption}</p>
          </div>
        </div>
      </figcaption>
    </figure>
  );
}
