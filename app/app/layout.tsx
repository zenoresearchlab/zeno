import type { Metadata } from "next";
import { Suspense } from "react";
import { DashboardProvider } from "@/components/dashboard/provider";
import { DashboardShell } from "@/components/dashboard/shell";
import "./dashboard.css";

export const metadata: Metadata = {
  title: { default: "Workspace — ZENO", template: "%s — ZENO Workspace" },
  description: "Configure privacy workflows, explore local cryptographic simulations, and inspect execution records in the ZENO workspace.",
  robots: { index: false, follow: false },
};

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<div className="d-loading">Loading ZENO workspace…</div>}><DashboardProvider><DashboardShell>{children}</DashboardShell></DashboardProvider></Suspense>;
}
