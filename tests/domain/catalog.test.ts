import { describe, expect, it } from "vitest";
import { productCreateSchema, productUpdateSchema } from "@/shared/contracts/catalog";
describe("catalogue request contracts", () => {
  it("accepts a product with one or more explicit variants and exact two-decimal prices", () => {
    const parsed = productCreateSchema.safeParse({ sku: "BAG-001", name: "Everyday bag", purchaseCost: "125.00", sellingPrice: "250.00", variants: [{ sku: "BAG-001-BLK", label: "Black" }] });
    expect(parsed.success).toBe(true);
  });
  it("rejects malformed monetary precision and products without variants", () => {
    const base = { sku: "SHOE-1", name: "Canvas shoe", purchaseCost: "10.005", sellingPrice: "20.00", variants: [{ sku: "SHOE-1-40", label: "Size 40" }] };
    expect(productCreateSchema.safeParse(base).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...base, purchaseCost: "10.00", variants: [] }).success).toBe(false);
  });
  it("requires a version and valid exact selling-price values for edits", () => {
    const base = { version: 1, sku: "BAG-001", name: "Everyday bag", sellingPrice: "250.00" };
    expect(productUpdateSchema.safeParse(base).success).toBe(true);
    expect(productUpdateSchema.safeParse({ ...base, version: 0 }).success).toBe(false);
    expect(productUpdateSchema.safeParse({ ...base, sellingPrice: "250.001" }).success).toBe(false);
  });
});
