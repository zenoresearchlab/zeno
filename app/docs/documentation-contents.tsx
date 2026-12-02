"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./documentation.module.css";

const contents = [
  { id: "overview", label: "Overview" },
  { id: "architecture", label: "Architecture" },
  { id: "cross-chain-messaging", label: "Cross-chain messaging" },
  { id: "cryptography", label: "Cryptographic foundations" },
  { id: "trust-assumptions", label: "Trust assumptions" },
  { id: "privacy-policies", label: "Disclosure policies" },
  { id: "proposed-sdk", label: "Repository SDK" },
  { id: "playground-guide", label: "First calculation" },
  { id: "product-status", label: "Implementation status" },
  { id: "further-reading", label: "Further reading" },
];

export function DocumentationContents() {
  const [activeId, setActiveId] = useState<string | null>(null);
  const links = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sections = contents.map(({ id }) => document.getElementById(id)).filter(section => section !== null);
    let frame = 0;

    function update() {
      frame = 0;
      if (!sections.length) return;
      const readingLine = Math.min(160, Math.max(100, window.innerHeight * 0.2));
      let current = sections[0];
      for (const section of sections) {
        if (section.getBoundingClientRect().top > readingLine) break;
        current = section;
      }
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
        current = sections[sections.length - 1];
      }
      setActiveId(current.id);
    }

    function scheduleUpdate() {
      if (!frame) frame = requestAnimationFrame(update);
    }

    scheduleUpdate();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, []);

  useEffect(() => {
    const strip = links.current;
    const active = strip?.querySelector<HTMLAnchorElement>('[aria-current="location"]');
    if (!strip || !active || strip.scrollWidth <= strip.clientWidth) return;
    const bounds = strip.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    // Move only the horizontal menu, preserving the reader's place in the document.
    if (item.left < bounds.left) strip.scrollLeft += item.left - bounds.left - 6;
    else if (item.right > bounds.right) strip.scrollLeft += item.right - bounds.right + 6;
  }, [activeId]);

  return (
    <nav className={styles.contents} aria-label="Documentation contents">
      <p>On this page</p>
      <div className={styles.contentsLinks} ref={links}>
        {contents.map(({ id, label }) => (
          <a key={id} href={`#${id}`} aria-current={activeId === id ? "location" : undefined}>{label}</a>
        ))}
      </div>
    </nav>
  );
}
