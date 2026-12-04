"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/dashboard/ui";
import { DocumentationContents } from "../documentation-contents";
import type { DocLink, NavGroup } from "./types";
import { topicBookmarks } from "./legacy";
import styles from "../documentation.module.css";

export function BookmarkResolver() {
  useEffect(() => {
    function resolve() {
      const match = topicBookmarks.find(([id]) => "#" + id === window.location.hash);
      if (match) window.location.replace(match[2]);
    }
    resolve();
    window.addEventListener("hashchange", resolve);
    return () => window.removeEventListener("hashchange", resolve);
  }, []);
  return null;
}

type Panel = "browse" | "contents";
type SearchEntry = DocLink & { detail: string };
const groupIcons: Record<string, string> = {
  "Getting started": "docs", Protocol: "network", "Confidential assets": "assets",
  Cryptography: "keys", Security: "proofs", Developers: "engine", Research: "playground", Resources: "overview",
};

export function DocumentationFrame({ groups, path, category, index, sections, children }: {
  groups: NavGroup[];
  path: string;
  category: string;
  index: SearchEntry[];
  sections: { id: string; title: string }[];
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState<Panel | null>(null);
  const controls = useRef<HTMLDivElement>(null);
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = words.length ? index.filter(item => words.every(word => (item.title + " " + item.detail).toLowerCase().includes(word))) : [];
  function close() {
    setPanel(null);
    setQuery("");
  }
  return <div className={styles.layout} data-panel={panel} onKeyDown={event => {
    if (event.key === "Escape" && panel) {
      controls.current?.querySelector<HTMLButtonElement>(`[aria-controls="doc-${panel}"]`)?.focus();
      close();
    }
  }}>
    <div className={styles.mobileControls} ref={controls}>
      <button type="button" aria-controls="doc-browse" aria-expanded={panel === "browse"} onClick={() => setPanel(panel === "browse" ? null : "browse")}>
        <Icon name="menu"/> Browse documentation
      </button>
      <button type="button" aria-controls="doc-contents" aria-expanded={panel === "contents"} onClick={() => setPanel(panel === "contents" ? null : "contents")}>
        On this page <Icon name="chevron" className={styles.chevron}/>
      </button>
    </div>
    <nav id="doc-browse" className={styles.sidebar} aria-label="Documentation navigation">
      <label className={styles.search}>
        <Icon name="search"/>
        <input type="search" aria-label="Search documentation" placeholder="Search docs" value={query} onChange={event => setQuery(event.target.value)}/>
      </label>
      {words.length ? <div className={styles.results}>
        <p role="status">{matches.length ? `${matches.length} ${matches.length === 1 ? "result" : "results"}` : "No matching articles or headings."}</p>
        <ul>{matches.map(item => <li key={item.href}><Link href={item.href} onClick={close}>{item.title}<small>{item.detail}</small></Link></li>)}</ul>
      </div> : groups.map(group => <details className={styles.navGroup} key={group.title} open={group.title === category}>
        <summary><Icon name={groupIcons[group.title]}/><span>{group.title}</span><Icon name="chevron" className={styles.chevron}/></summary>
        <ul>{group.links.map(link => <li key={link.href}><Link href={link.href} onClick={close} aria-current={link.href === path && group.title === category ? "page" : undefined}>{link.title}</Link></li>)}</ul>
      </details>)}
    </nav>
    <aside id="doc-contents" className={styles.toc}><DocumentationContents sections={sections} onNavigate={close}/></aside>
    {children}
  </div>;
}
