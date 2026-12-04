import { curves } from "snarkjs";

// Ceremony and verification APIs in snarkjs 0.7.6 do not accept a thread limit.
// In our isolated CLI/worker, share a single-thread curve through the cache used
// internally by the pinned ffjavascript version.
export async function initializeCurve() {
  const curve = await curves.getCurveFromName("bn128", { singleThread: true });
  globalThis.curve_bn128 = curve;
  return curve;
}
