import { describe, expect, it } from "vitest";
import { transferCreateSchema, transferReasonSchema } from "@/shared/contracts/transfers";
const base = { sourceStoreId: "store-a", destinationStoreId: "store-b", lines: [{ variantId: "variant-1", quantity: 3 }] };
describe("transfer request contracts", () => {
  it("accepts a distinct-store draft with positive integer quantities", () => { expect(transferCreateSchema.safeParse(base).success).toBe(true); });
  it("rejects same-store and duplicate-variant drafts", () => {
    expect(transferCreateSchema.safeParse({ ...base, destinationStoreId: "store-a" }).success).toBe(false);
    expect(transferCreateSchema.safeParse({ ...base, lines: [...base.lines, { variantId: "variant-1", quantity: 1 }] }).success).toBe(false);
  });
  it("rejects fractional, zero and negative quantities and requires a cancel reason", () => {
    for (const quantity of [0, -1, 1.5]) expect(transferCreateSchema.safeParse({ ...base, lines: [{ variantId: "v", quantity }] }).success).toBe(false);
    expect(transferReasonSchema.safeParse({ reason: "  " }).success).toBe(false);
  });
});
