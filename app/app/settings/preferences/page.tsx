import type { Metadata } from "next";
import { SettingsWorkspace } from "@/components/dashboard/settings";
export const metadata: Metadata = { title: "Preferences" };
export default function Page() { return <SettingsWorkspace section="preferences" />; }
