import { connection } from "next/server";
import { inspectOperator, statusHeaders } from "@/lib/protocol/public-status";

// Inspect only this host's public deployment. Never forward to another operator.
export async function GET() {
  await connection();
  return Response.json(await inspectOperator(), { headers: statusHeaders });
}
