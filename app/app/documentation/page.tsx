import type { Metadata } from "next";
import { DashboardDocumentation } from "@/components/dashboard/settings";
export const metadata: Metadata = { title: "Documentation" };
export default function Page() { return <DashboardDocumentation />; }
