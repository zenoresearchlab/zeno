import { ProtectedPage } from "@/components/protocol/access";
import { ProtocolOverview } from "@/components/protocol/overview";
export default function Page() {
  return <ProtectedPage><ProtocolOverview /></ProtectedPage>;
}
