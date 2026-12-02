import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ProtocolAccess } from "@/components/protocol/access";
import "./console.css";

export const metadata: Metadata = {
  title: { default: "Protocol Overview — ZENO", template: "%s — ZENO" },
  description: "The developer workspace for ZENO’s Confidential Interoperability Protocol.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return <ProtocolAccess>{children}</ProtocolAccess>;
}
