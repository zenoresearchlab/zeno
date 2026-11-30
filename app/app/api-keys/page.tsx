import type { Metadata } from "next";
import { ApiKeysWorkspace } from "@/components/dashboard/settings";
export const metadata: Metadata = { title: "API Keys" };
export default function Page() { return <ApiKeysWorkspace />; }
