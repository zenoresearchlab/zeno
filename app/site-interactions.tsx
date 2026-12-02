"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { MotionConfig } from "motion/react";
import { ZenoLogo } from "./zeno-logo";
import { OfficialXLink } from "./official-x-link";
import { GitHubLink } from "./github-link";
import styles from "./site-chrome.module.css";

const ContactContext = createContext<() => void>(() => {});

export function ContactButton({ children, className = "" }: { children: ReactNode; className?: string }) {
  const openContact = useContext(ContactContext);
  return <button type="button" className={className} onClick={openContact}>{children}</button>;
}

export function SiteProvider({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const readyHeading = useRef<HTMLHeadingElement>(null);
  const [prepared, setPrepared] = useState(false);
  const [emailHref, setEmailHref] = useState("");

  useEffect(() => { if (prepared) readyHeading.current?.focus(); }, [prepared]);

  function openContact() { setPrepared(false); dialog.current?.showModal(); }
  function prepareEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const subject = encodeURIComponent(`Hello ZENO — ${data.get("topic")}`);
    const body = encodeURIComponent(`Hi ZENO,\n\n${data.get("message")}\n\n${data.get("name")}\n${data.get("email")}`);
    setEmailHref(`mailto:hello@zeno.finance?subject=${subject}&body=${body}`);
    setPrepared(true);
  }

  return <MotionConfig reducedMotion="user"><ContactContext.Provider value={openContact}>
    {children}
    <dialog ref={dialog} className={`contact-dialog ${styles.contact}`} aria-labelledby="dialog-title" onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="dialog-content">
        <button type="button" className="dialog-close" aria-label="Close contact form" onClick={() => dialog.current?.close()}>×</button>
        <h2 id="dialog-title">Get in touch.</h2>
        {prepared && <div className="email-ready" role="status"><h3 ref={readyHeading} tabIndex={-1}>Your introduction is ready.</h3><p>Open your email app to review and send your message to hello@zeno.finance.</p><a className="button button-dark" href={emailHref}>Open email app</a><button type="button" className="text-link" onClick={() => { setPrepared(false); requestAnimationFrame(() => dialog.current?.querySelector<HTMLInputElement>("input[name=name]")?.focus()); }}>Edit your message</button></div>}
        <form onSubmit={prepareEmail} hidden={prepared}>
          <div className="form-row"><label>Your name<input name="name" autoComplete="name" placeholder="Alex Morgan" required maxLength={100} /></label><label>Email address<input name="email" type="email" autoComplete="email" placeholder="alex@example.com" required maxLength={200} /></label></div>
          <label>I&apos;m interested in<span className="select-wrap"><select name="topic" defaultValue="Protocol architecture"><option>Protocol architecture</option><option>Developer tooling</option><option>Research collaboration</option><option>Enterprise applications</option><option>Something else</option></select></span></label>
          <label>What are you exploring?<textarea name="message" rows={4} placeholder="What should your application keep encrypted, and who needs to see the result?" required maxLength={4000} /></label>
          <button className="button button-dark" type="submit">Prepare my email</button><p className="form-note">Review and send from your own email app.</p>
        </form>
      </div>
    </dialog>
  </ContactContext.Provider></MotionConfig>;
}

const navigation = [
  { label: "Protocol", href: "/#protocol" },
  { label: "Architecture", href: "/#technology" },
  { label: "Applications", href: "/#solutions" },
  { label: "Developers", href: "/#developers" },
  { label: "Docs", href: "/docs" },
  { label: "Changelog", href: "/changelog" },
];

export function SiteHeader({ currentPage }: { currentPage?: "docs" | "changelog" }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const header = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    menu.current?.querySelector("a")?.focus({ preventScroll: true });
    function onOutside(event: PointerEvent) { if (!header.current?.contains(event.target as Node)) setMobileOpen(false); }
    function onEscape(event: KeyboardEvent) { if (event.key === "Escape") { setMobileOpen(false); toggle.current?.focus(); } }
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("keydown", onEscape);
    return () => { document.removeEventListener("pointerdown", onOutside); document.removeEventListener("keydown", onEscape); };
  }, [mobileOpen]);

  return <header className={styles.header} ref={header} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setMobileOpen(false);
  }}>
    <Link className={styles.brand} href="/" aria-label="ZENO home"><ZenoLogo /></Link>
    <nav ref={menu} id="main-navigation" className={styles.nav} data-open={mobileOpen} aria-label="Main navigation">
      {navigation.map((link) => <Link href={link.href} key={link.label} aria-current={currentPage && link.href === `/${currentPage}` ? "page" : undefined} onClick={() => setMobileOpen(false)}>{link.label}</Link>)}
    </nav>
    <div className={styles.actions}>
      <OfficialXLink className={styles.social} />
      <GitHubLink className={styles.github} />
      <Link className={styles.dashboard} href="/dashboard" onClick={() => setMobileOpen(false)}>Open dashboard</Link>
      <button ref={toggle} type="button" className={styles.toggle} aria-label={mobileOpen ? "Close navigation" : "Open navigation"} aria-controls="main-navigation" aria-expanded={mobileOpen} onClick={() => setMobileOpen(!mobileOpen)}>
        <span /><span />
      </button>
    </div>
  </header>;
}
