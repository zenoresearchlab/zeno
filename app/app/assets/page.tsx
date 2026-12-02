import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { AssetsWorkspace } from "@/components/dashboard/finance";
export const metadata: Metadata = { title: "Assets" };
export default function Page() {
  return <ProtectedPage><AssetsWorkspace /></ProtectedPage>;
}
