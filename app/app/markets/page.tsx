import type { Metadata } from "next";
import { MarketsWorkspace } from "@/components/dashboard/finance";
export const metadata: Metadata = { title: "Markets" };
export default function Page() { return <MarketsWorkspace />; }
