import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getSessionUser: vi.fn(), listProducts: vi.fn(), createProduct: vi.fn(), updateVariant: vi.fn(), ProductCommandError: class ProductCommandError extends Error { constructor(readonly reason: string) { super(reason); } } }));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/catalog/application/product-service", () => ({ listProducts: mocks.listProducts, createProduct: mocks.createProduct, updateVariant: mocks.updateVariant, ProductCommandError: mocks.ProductCommandError }));
import { GET, POST } from "@/app/api/v1/catalog/products/route";
import { PATCH } from "@/app/api/v1/catalog/variants/[variantId]/route";
beforeEach(() => { vi.clearAllMocks(); mocks.getSessionUser.mockResolvedValue({ id: "usr_admin", name: "Admin", role: { id: "role_admin", name: "Administrator" }, assignedStores: [], permissions: ["products.view", "products.create"], mustChangePassword: false }); });

describe("catalog product APIs", () => {
  it("lists products with filters and strips costs for callers without cost permission", async () => {
    mocks.listProducts.mockResolvedValue({ data: [{ publicId: "product_01", title: "Sandal", purchaseCost: "10.00", variants: [{ sku: "S-1", purchaseCostOverride: "2.00", averageCost: "3.00" }] }], meta: { page: 1, perPage: 25, total: 1, totalPages: 1 } });
    const response = await GET(new Request("https://app.example.test/api/v1/catalog/products?search=sandal&perPage=25", { headers: { cookie: "bms_session=session" } }));
    expect(response.status).toBe(200); expect(mocks.listProducts).toHaveBeenCalledWith(expect.objectContaining({ search: "sandal", page: 1, perPage: 25 }));
    const body = await response.json(); expect(body.data.data[0]).not.toHaveProperty("purchaseCost"); expect(body.data.data[0].variants[0]).not.toHaveProperty("averageCost");
  });
  it("rejects an invalid query before listing", async () => {
    const response = await GET(new Request("https://app.example.test/api/v1/catalog/products?page=0", { headers: { cookie: "bms_session=session" } }));
    expect(response.status).toBe(400); expect(mocks.listProducts).not.toHaveBeenCalled();
  });
  it("requires an idempotency key before creating a product", async () => {
    const response = await POST(new Request("https://app.example.test/api/v1/catalog/products", { method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", cookie: "bms_session=session" }, body: JSON.stringify({}) }));
    expect(response.status).toBe(400); expect(mocks.createProduct).not.toHaveBeenCalled();
  });
  it("blocks variant cost edits without the cost permission", async () => {
    const variantId = "12345678901234567890123456";
    const response = await PATCH(new Request(`https://app.example.test/api/v1/catalog/variants/${variantId}`, { method: "PATCH", headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "variant-edit-001", cookie: "bms_session=session" }, body: JSON.stringify({ version: 1, purchaseCostOverride: "10.00" }) }));
    expect(response.status).toBe(403); expect(mocks.updateVariant).not.toHaveBeenCalled();
  });
});
