import type { ReactNode } from "react";

const paths: Record<string, string> = {
  overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  engine: "M8 8h8v8H8z M12 2v6 M12 16v6 M2 12h6 M16 12h6 M5 5l3 3 M16 16l3 3 M5 19l3-3 M16 8l3-3",
  compute: "M5 3h14v18H5z M8 7h8 M8 11h2 M14 11h2 M8 15h2 M14 15h2",
  proofs: "M12 3l8 4v5c0 5-8 9-8 9s-8-4-8-9V7z M8 12l3 3 5-6",
  receipts: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 7h6 M9 11h6 M9 15h3",
  assets: "M3 7h18v14H3z M3 7l14-4v4 M15 12h6v5h-6z",
  payments: "M3 8h18 M17 4l4 4-4 4 M21 16H3 M7 12l-4 4 4 4",
  markets: "M4 20V10 M10 20V4 M16 20v-8 M22 20H2",
  ai: "M8 3v3 M16 3v3 M8 18v3 M16 18v3 M3 8h3 M18 8h3 M3 16h3 M18 16h3 M6 6h12v12H6z M10 10h4v4h-4z",
  playground: "M9 3v6l-5 9c-1 2 0 3 2 3h12c2 0 3-1 2-3l-5-9V3 M7 3h10 M8 14h8",
  keys: "M15 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10 M11 12l-8 8 M3 16l4 4 M6 13l4 4",
  docs: "M4 3h11l5 5v13H4z M14 3v6h6 M8 13h8 M8 17h5",
  network: "M9 3h6v6H9z M2 16h6v6H2z M16 16h6v6h-6z M12 9v4 M5 16v-3h14v3",
  security: "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3",
  settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2",
  search: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6",
  bell: "M5 17h14l-2-4V9a5 5 0 0 0-10 0v4z M10 21h4",
  menu: "M4 6h16 M4 12h16 M4 18h16", close: "M5 5l14 14 M19 5 5 19",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1 1 M18 18l1 1 M5 19l1-1 M18 6l1-1",
  moon: "M20.5 14a8.5 8.5 0 0 1-10.5-10.5A8.5 8.5 0 1 0 20.5 14Z",
  chevron: "M9 5l7 7-7 7", plus: "M12 5v14 M5 12h14", wallet: "M3 6h18v15H3z M3 6l14-3v3 M15 12h6v5h-6z",
};
export function Icon({ name, className = "" }: { name: string; className?: string }) { return <svg className={`d-icon ${className}`} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] ?? paths.engine} /></svg>; }
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "yellow" | "green" | "red" }) { return <span className={`d-badge d-badge-${tone}`}>{children}</span>; }
export function PageHeading({ eyebrow, title, description, children }: { eyebrow?: string; title: string; description: string; children?: ReactNode }) { return <div className="d-page-heading"><div>{eyebrow && <p className="d-eyebrow">{eyebrow}</p>}<h1>{title}</h1><p>{description}</p></div>{children && <div className="d-heading-actions">{children}</div>}</div>; }
export function Panel({ title, description, children, actions, className = "" }: { title?: string; description?: string; children: ReactNode; actions?: ReactNode; className?: string }) { return <section className={`d-panel ${className}`}>{title && <div className="d-panel-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{actions}</div>}{children}</section>; }
export function EmptyState({ icon = "receipts", title, children }: { icon?: string; title: string; children: ReactNode }) { return <div className="d-empty"><span className="d-empty-icon"><Icon name={icon} /></span><h3>{title}</h3><p>{children}</p></div>; }
export function Notice({ children }: { children: ReactNode }) { return <div className="d-notice"><Icon name="security" /><p>{children}</p></div>; }
export function short(value: string | null | undefined) { return value ? `${value.slice(0, 7)}…${value.slice(-5)}` : "—"; }
export function dateTime(value: string) { return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Makassar" }).format(new Date(value)); }
