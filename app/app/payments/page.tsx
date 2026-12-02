import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { PaymentsWorkspace } from "@/components/dashboard/finance";
export const metadata: Metadata = { title: "Payments" };
export default function Page() {
  return <ProtectedPage><PaymentsWorkspace /></ProtectedPage>;
}
