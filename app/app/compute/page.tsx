import type { Metadata } from "next";
import { ComputeWorkspace } from "@/components/dashboard/compute";
export const metadata: Metadata = { title: "Compute" };
export default function Page() { return <ComputeWorkspace />; }
