import { engineBody, withEngineWallet } from "@/lib/engine/http";
import { executeEnginePayload } from "@/lib/engine/service";
import { EngineError } from "@/lib/engine/store";

export function POST(request: Request) {
  return withEngineWallet(request, async (owner) => {
    const value = await engineBody(request, 1024);
    if (
      !value ||
      typeof value !== "object" ||
      Object.keys(value).length !== 1 ||
      !("payloadId" in value) ||
      typeof value.payloadId !== "string" ||
      value.payloadId.length !== 36
    )
      throw new EngineError("Expected a payload ID.");
    return executeEnginePayload(owner, value.payloadId);
  });
}
