/** Server-side transport for the configured Redis REST endpoint. */
export async function redisCommand(url: string, token: string, args: (string | number)[]): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (response.ok) {
    const reply: unknown = await response.json();
    if (reply && typeof reply === "object" && !("error" in reply) && "result" in reply) return reply.result;
  }
  throw new Error("Redis command unavailable.");
}
