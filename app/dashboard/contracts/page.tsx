import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { ContractsPanel } from "@/components/protocol/contracts";

export const metadata: Metadata = { title: "Contracts" };
export default function Page() {
  return <ProtectedPage><ContractsPanel /></ProtectedPage>;
}
