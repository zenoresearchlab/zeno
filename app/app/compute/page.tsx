import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { ComputeWorkspace } from "@/components/dashboard/compute";
export const metadata: Metadata = { title: "Compute" };
export default function Page() {
  return <ProtectedPage><ComputeWorkspace /></ProtectedPage>;
}
