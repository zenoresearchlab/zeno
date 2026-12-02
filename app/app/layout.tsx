import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AccountWorkspace } from "@/components/dashboard/account-workspace";
import { ProtocolAccess } from "@/components/protocol/access";
import "../dashboard/console.css";
import "./dashboard.css";

export const metadata: Metadata = {
  title: { default: "Local tools — ZENO", template: "%s — ZENO Local Tools" },
  robots: { index: false, follow: false },
};

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const tools = (
    <AccountWorkspace>
      <section className="dashboard pc-legacy">{children}</section>
    </AccountWorkspace>
  );
  return <ProtocolAccess signedInContent={tools}>{children}</ProtocolAccess>;
}
