import { describe, expect, it } from "vitest";
import { ADMIN_ONLY_BY_DEFAULT, PERMISSION_CATALOG } from "@/backend/modules/access-control/domain/permission-catalog";
import { createPublicId } from "@/backend/shared/domain/public-id";

describe("bootstrap primitives", () => {
  it("provides unique permission keys including required administrator-only actions", () => {
    const codes = PERMISSION_CATALOG.map(({ code }) => code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toContain("customers.restore");
    expect(codes).toContain("exchanges.goods_receipt_override");
    expect(ADMIN_ONLY_BY_DEFAULT.has("orders.stock_override")).toBe(true);
  });

  it("creates opaque 26-character Crockford Base32 IDs with ordered timestamp prefixes", () => {
    const first = createPublicId(1_800_000_000_000);
    const second = createPublicId(1_800_000_000_001);
    expect(first).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(second.slice(0, 10) > first.slice(0, 10)).toBe(true);
    expect(createPublicId()).toHaveLength(26);
    expect(() => createPublicId(-1)).toThrow(RangeError);
  });
});
