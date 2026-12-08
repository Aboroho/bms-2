import { randomBytes } from "node:crypto";

const CROCKFORD_BASE32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Generate a ULID-shaped opaque public identifier (48-bit time + 80-bit CSPRNG). */
export function createPublicId(now = Date.now()): string {
  if (!Number.isSafeInteger(now) || now < 0 || now >= 2 ** 48) {
    throw new RangeError("Timestamp is outside the public ID range.");
  }
  const timestampPart = encodeBase32(BigInt(now), 10);
  const randomPart = encodeBase32(BigInt(`0x${randomBytes(10).toString("hex")}`), 16);
  return timestampPart + randomPart;
}

function encodeBase32(value: bigint, length: number): string {
  let remaining = value;
  let result = "";
  for (let index = 0; index < length; index += 1) {
    result = CROCKFORD_BASE32[Number(remaining & BigInt(31))] + result;
    remaining >>= BigInt(5);
  }
  return result;
}
