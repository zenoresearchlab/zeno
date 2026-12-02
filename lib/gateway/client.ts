"use client";
export async function protocolJson<T>(path: "gateway" | "contracts", body?: unknown): Promise<T> {
  const response = await fetch(
    "/api/protocol/" + path,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Request failed.");
  return data;
}
export function shortHex(value: string | null) {
  return value ? value.slice(0, 8) + "…" + value.slice(-6) : "—";
}
