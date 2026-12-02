import { redirect } from "next/navigation";
import { ProtectedPage } from "@/components/protocol/access";

function OpenDashboard() {
  return redirect("/dashboard");
}

export default function Page() {
  return <ProtectedPage><OpenDashboard /></ProtectedPage>;
}
