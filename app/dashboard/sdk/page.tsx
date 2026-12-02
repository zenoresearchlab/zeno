import { ProtectedPage } from "@/components/protocol/access";
import type { Metadata } from "next";
import { SdkPanel } from "@/components/protocol/sdk";

export const metadata: Metadata = { title: "SDK" };
export default function Page() {
  return <ProtectedPage><SdkPanel /></ProtectedPage>;
}
