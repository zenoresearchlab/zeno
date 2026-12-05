import { connection } from "next/server";
import { inspectWorkspace, statusHeaders } from "@/lib/protocol/public-status";

export async function GET() {
  await connection();
  return Response.json(await inspectWorkspace(), { headers: statusHeaders });
}
