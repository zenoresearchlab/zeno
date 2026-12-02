import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { EnginePanel } from "@/components/protocol/engine";

export const metadata: Metadata = { title: "Engine" };
export default function Page() {
  return <ProtectedPage><EnginePanel /></ProtectedPage>;
}
