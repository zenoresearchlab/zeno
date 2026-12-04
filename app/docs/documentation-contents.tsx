"use client";

import { useEffect, useState } from "react";
import styles from "./documentation.module.css";

export function DocumentationContents({ sections, onNavigate }: { sections: { id: string; title: string }[]; onNavigate: () => void }) {
  const [active, setActive] = useState(sections[0]?.id);
  useEffect(() => {
    const headings = sections.map(({ id }) => document.getElementById(id)).filter(node => node !== null);
    let frame = 0;
    function update() {
      frame = 0;
      let current = headings[0];
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top > 120) break;
        current = heading;
      }
      if (current) setActive(current.id);
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(update); }
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule); };
  }, [sections]);
  return <nav className={styles.contents} aria-label="On this page">
    <p>On this page</p><ul>{sections.map(({ id, title }) =>
      <li key={id}><a href={"#" + id} onClick={onNavigate} aria-current={active === id ? "location" : undefined}>{title}</a></li>
    )}</ul>
  </nav>;
}
