import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { DashboardPlayground } from "@/components/dashboard/settings";
export const metadata: Metadata = { title: "Playground" };
export default function Page() {
  return <ProtectedPage><DashboardPlayground /></ProtectedPage>;
}
