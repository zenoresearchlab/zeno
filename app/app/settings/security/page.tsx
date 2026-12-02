import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { SettingsWorkspace } from "@/components/dashboard/settings";
export const metadata: Metadata = { title: "Security" };
export default function Page() {
  return <ProtectedPage><SettingsWorkspace section="security" /></ProtectedPage>;
}
