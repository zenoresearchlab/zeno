import type { Metadata } from "next";
import { PolicyBuilder } from "@/components/dashboard/engine";
export const metadata: Metadata = { title: "Privacy Engine" };
export default function Page() { return <PolicyBuilder />; }
