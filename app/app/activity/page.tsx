import type { Metadata } from "next";
import { AssetsWorkspace } from "@/components/assets/asset-workspace";
import { ProtectedPage } from "@/components/protocol/access";

export const metadata: Metadata = { title: "Activity" };

export default function Page() {
  return <ProtectedPage><AssetsWorkspace activity /></ProtectedPage>;
}
