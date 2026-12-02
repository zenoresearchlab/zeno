import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { GatewayPanel } from "@/components/protocol/gateway";

export const metadata: Metadata = { title: "Gateway" };
export default function Page() {
  return <ProtectedPage><GatewayPanel /></ProtectedPage>;
}
