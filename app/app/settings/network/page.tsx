import type { Metadata } from "next";
import { SettingsWorkspace } from "@/components/dashboard/settings";
export const metadata: Metadata = { title: "Network" };
export default function Page() { return <SettingsWorkspace section="network" />; }
