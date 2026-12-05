import type { Metadata } from "next";
import { ProtectedPage } from "@/components/protocol/access";
import { UsdgWorkspace } from "@/components/usdg/usdg-workspace";

export const metadata: Metadata = { title: "USDG vault" };

export default function Page() {
  return <ProtectedPage><UsdgWorkspace /></ProtectedPage>;
}
