import { MAX_ASSET_UNITS } from "./asset-client-crypto";
import type { AssetDirection } from "./asset-envelope";

const width = MAX_ASSET_UNITS.toString(2).length;
const leftPadding = MAX_ASSET_UNITS + BigInt(1);
const rightPadding = MAX_ASSET_UNITS + BigInt(2);

// x > y precisely when their most significant differing bit is 1 in x and
// 0 in y. Encode each high prefix in its own SIMD slot, with distinct
// out-of-range values on either side for bits that cannot participate.
function prefix(value: bigint, shift: bigint, bit: bigint, padding: bigint) {
  const word = value >> shift;
  return (word & BigInt(1)) === bit ? word >> BigInt(1) : padding;
}

export function assetSlots(kind: "amount" | "balance", value: bigint) {
  const slots = new BigInt64Array(1 + 2 * width);
  slots[0] = value;
  const headroom = MAX_ASSET_UNITS - value;
  for (let i = 0; i < width; i++) {
    const bit = BigInt(i);
    if (kind === "balance") {
      slots[1 + i] = prefix(value, bit, BigInt(0), leftPadding);
      slots[1 + width + i] = prefix(value, bit, BigInt(1), leftPadding);
    } else {
      // Debit subtracts prefixes for amount > balance. Credit adds negated
      // prefixes for balance > (cap - amount), checking overflow concurrently.
      slots[1 + i] = prefix(value, bit, BigInt(1), rightPadding);
      slots[1 + width + i] = -prefix(headroom, bit, BigInt(0), rightPadding);
    }
  }
  return slots;
}

export function hasRangeViolation(result: BigInt64Array | BigUint64Array, direction: AssetDirection) {
  const start = direction === "debit" ? 1 : 1 + width;
  return result.subarray(start, start + width).includes(BigInt(0));
}
