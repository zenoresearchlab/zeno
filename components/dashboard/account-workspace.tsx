"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useProtocolWallet } from "@/components/wallet/wallet-access";
import { DashboardProvider } from "./provider";

export function AccountWorkspace({ children }: { children: ReactNode }) {
  const wallet = useProtocolWallet();
  const pathname = usePathname();
  if (["/app", "/app/assets", "/app/usdg", "/app/activity", "/app/settings"].includes(pathname)) return children;
  const accountNetwork = `${wallet.session.address.toLowerCase()}:${wallet.session.chainId}`;
  return <DashboardProvider key={accountNetwork} wallet={wallet}><section className="dashboard pc-legacy">{children}</section></DashboardProvider>;
}
