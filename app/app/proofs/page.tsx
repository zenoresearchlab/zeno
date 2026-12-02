import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { ProofWorkspace } from "@/components/dashboard/proofs";
export const metadata: Metadata = { title: "Proofs" };
export default function Page() {
  return <ProtectedPage><ProofWorkspace /></ProtectedPage>;
}
