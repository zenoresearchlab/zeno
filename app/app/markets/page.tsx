import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { MarketsWorkspace } from "@/components/dashboard/finance";
export const metadata: Metadata = { title: "Markets" };
export default function Page() {
  return <ProtectedPage><MarketsWorkspace /></ProtectedPage>;
}
