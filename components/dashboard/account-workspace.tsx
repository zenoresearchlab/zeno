"use client";

import type { ReactNode } from "react";
import { useProtocolWallet } from "@/components/wallet/wallet-access";
import { DashboardProvider } from "./provider";

export function AccountWorkspace({ children }: { children: ReactNode }) {
  const wallet = useProtocolWallet();
  const accountNetwork = `${wallet.session.address.toLowerCase()}:${wallet.session.chainId}`;
  return <DashboardProvider key={accountNetwork} wallet={wallet}>{children}</DashboardProvider>;
}
