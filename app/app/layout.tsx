import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AccountWorkspace } from "@/components/dashboard/account-workspace";
import { ProtocolAccess } from "@/components/protocol/access";
import "../dashboard/console.css";
import "./dashboard.css";

export const metadata: Metadata = {
  title: { default: "Assets — ZENO App", template: "%s — ZENO App" },
  robots: { index: false, follow: false },
};

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const tools = <AccountWorkspace>{children}</AccountWorkspace>;
  return <ProtocolAccess signedInContent={tools}>{children}</ProtocolAccess>;
}
