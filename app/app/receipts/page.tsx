import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { ReceiptExplorer } from "@/components/dashboard/receipts";
export const metadata: Metadata = { title: "Execution Receipts" };
export default function Page() {
  return <ProtectedPage><ReceiptExplorer /></ProtectedPage>;
}
