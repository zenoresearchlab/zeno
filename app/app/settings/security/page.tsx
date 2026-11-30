import type { Metadata } from "next";
import { SettingsWorkspace } from "@/components/dashboard/settings";
export const metadata: Metadata = { title: "Security" };
export default function Page() { return <SettingsWorkspace section="security" />; }
