import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { PolicyBuilder } from "@/components/dashboard/engine";
export const metadata: Metadata = { title: "Policy builder" };
export default function Page() {
  return <ProtectedPage><PolicyBuilder /></ProtectedPage>;
}
