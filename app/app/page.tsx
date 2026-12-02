import { AssetsWorkspace } from "@/components/assets/asset-workspace";
import { ProtectedPage } from "@/components/protocol/access";

export default function Page() {
  return <ProtectedPage><AssetsWorkspace /></ProtectedPage>;
}
