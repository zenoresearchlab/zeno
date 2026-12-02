import type { Metadata } from "next";
import "./globals.css";

const title = "ZENO — Confidential Interoperability Protocol";
const description = "ZENO is building a protocol for encrypted cross-chain messaging, computation, and programmable disclosure. Initial research focuses on Robinhood Chain.";

export const metadata: Metadata = {
  title,
  description,
  category: "Cryptographic Infrastructure",
  openGraph: {
    title,
    description,
    siteName: "ZENO",
    type: "website",
    locale: "en_US",
  },
  twitter: {
    card: "summary",
    site: "@zenoprivate",
    creator: "@zenoprivate",
    title,
    description,
  },
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full">
      <body>
        {children}
        <noscript><style>{".magic-reveal { opacity: 1 !important; filter: none !important; transform: none !important; }"}</style></noscript>
      </body>
    </html>
  );
}
