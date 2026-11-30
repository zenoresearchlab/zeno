import type { Metadata } from "next";
import { PrivateAiWorkspace } from "@/components/dashboard/settings";
export const metadata: Metadata = { title: "Private AI" };
export default function Page() { return <PrivateAiWorkspace />; }
