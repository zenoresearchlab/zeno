import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ZENO — Adaptive Privacy Infrastructure",
  description:
    "ZENO is building programmable privacy infrastructure for confidential computation, private verification, and the next generation of Web3 and AI applications.",
  openGraph: {
    title: "Privacy, programmed by design.",
    description: "Discover ZENO, an adaptive privacy infrastructure designed to bring programmable confidentiality to digital applications.",
    siteName: "ZENO",
    type: "website",
    locale: "en_US",
  },
  twitter: {
    card: "summary",
    site: "@zenoprivate",
    creator: "@zenoprivate",
    title: "Privacy, programmed by design.",
    description: "Discover ZENO, an adaptive privacy infrastructure designed to bring programmable confidentiality to digital applications.",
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
