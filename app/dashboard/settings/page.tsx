import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { ProtocolSettings } from "@/components/protocol/settings";

export const metadata: Metadata = { title: "Settings" };
export default function Page() {
  return <ProtectedPage><ProtocolSettings /></ProtectedPage>;
}
