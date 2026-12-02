import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { SettingsWorkspace } from "@/components/dashboard/settings";
export const metadata: Metadata = { title: "Preferences" };
export default function Page() {
  return <ProtectedPage><SettingsWorkspace section="preferences" /></ProtectedPage>;
}
