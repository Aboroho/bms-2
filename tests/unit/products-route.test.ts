import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getSessionUser: vi.fn(), listProducts: vi.fn(), createProduct: vi.fn(), patchProduct: vi.fn(), updateVariant: vi.fn(), setProductStatus: vi.fn(), deleteProduct: vi.fn(), ProductCommandError: class ProductCommandError extends Error { constructor(readonly reason: string) { super(reason); } } }));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/catalog/application/product-service", () => ({ listProducts: mocks.listProducts, createProduct: mocks.createProduct, updateVariant: mocks.updateVariant, setProductStatus: mocks.setProductStatus, deleteProduct: mocks.deleteProduct, ProductCommandError: mocks.ProductCommandError }));
vi.mock("@/backend/modules/catalog/application/product-update-service", () => ({ patchProduct: mocks.patchProduct }));
import { GET, POST } from "@/app/api/v1/catalog/products/route";
import { PATCH } from "@/app/api/v1/catalog/variants/[variantId]/route";
import { POST as productAction } from "@/app/api/v1/catalog/products/[productId]/[action]/route";
import { DELETE as deleteProductRoute, PATCH as patchProductRoute } from "@/app/api/v1/catalog/products/[productId]/route";
beforeEach(() => { vi.clearAllMocks(); mocks.getSessionUser.mockResolvedValue({ id: "usr_admin", name: "Admin", role: { id: "role_admin", name: "Administrator" }, assignedStores: [], permissions: ["products.view", "products.create", "products.edit", "products.delete"], mustChangePassword: false }); });

describe("catalog product APIs", () => {
  it("lists products with filters and strips costs for callers without cost permission", async () => {
    mocks.listProducts.mockResolvedValue({ data: [{ publicId: "product_01", title: "Sandal", purchaseCost: "10.00", variants: [{ sku: "S-1", purchaseCostOverride: "2.00", averageCost: "3.00" }] }], meta: { page: 1, perPage: 25, total: 1, totalPages: 1 } });
    const response = await GET(new Request("https://app.example.test/api/v1/catalog/products?search=sandal&perPage=25", { headers: { cookie: "bms_session=session" } }));
    expect(response.status).toBe(200); expect(mocks.listProducts).toHaveBeenCalledWith(expect.objectContaining({ search: "sandal", page: 1, perPage: 25 }));
    const body = await response.json(); expect(body.data[0]).not.toHaveProperty("purchaseCost"); expect(body.data[0].variants[0]).not.toHaveProperty("averageCost"); expect(body.meta.totalPages).toBe(1);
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
  it("forwards versioned product edits after validating the request", async () => {
    const productId = "12345678901234567890123456";
    mocks.patchProduct.mockResolvedValue({ data: { product: { publicId: productId, title: "Updated Sandal", version: 2 } }, status: 200, replayed: false });
    const response = await patchProductRoute(new Request(`https://app.example.test/api/v1/catalog/products/${productId}`, { method: "PATCH", headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "product-patch-002", cookie: "bms_session=session" }, body: JSON.stringify({ version: 1, title: "Updated Sandal" }) }));
    expect(response.status).toBe(200); expect(mocks.patchProduct).toHaveBeenCalledWith(productId, { version: 1, title: "Updated Sandal" }, "usr_admin", "product-patch-002");
  });
  it("accepts a versioned variant preview proposal for atomic application", async () => {
    const productId = "12345678901234567890123456", attributeId="12345678901234567890123457", valueId="12345678901234567890123458";
    const variantChanges={apply:true as const,attributes:[{attributeId,valueIds:[valueId]}],variants:[{combination:[valueId],sku:"SKU-BLACK"}]};
    mocks.patchProduct.mockResolvedValue({data:{product:{publicId:productId,version:2},variantChangeSummary:{created:1,removed:0,deactivated:0,kept:0}},status:200,replayed:false});
    const response=await patchProductRoute(new Request(`https://app.example.test/api/v1/catalog/products/${productId}`,{method:"PATCH",headers:{origin:"https://app.example.test","content-type":"application/json","idempotency-key":"product-variants-apply-01",cookie:"bms_session=session"},body:JSON.stringify({version:1,variantChanges})}));
    expect(response.status).toBe(200);expect(mocks.patchProduct).toHaveBeenCalledWith(productId,{version:1,variantChanges},"usr_admin","product-variants-apply-01");
  });
  it("requires cost permission for purchase-cost changes", async () => {
    const productId = "12345678901234567890123456";
    const response = await patchProductRoute(new Request(`https://app.example.test/api/v1/catalog/products/${productId}`, { method: "PATCH", headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "product-patch-001", cookie: "bms_session=session" }, body: JSON.stringify({ version: 1, purchaseCost: "50.00" }) }));
    expect(response.status).toBe(403); expect(mocks.patchProduct).not.toHaveBeenCalled();
  });
  it("requires a current product version for lifecycle changes and deletes", async () => {
    const productId = "12345678901234567890123456";
    mocks.setProductStatus.mockResolvedValue({ data: { product: { status: "inactive" } }, status: 200, replayed: false });
    mocks.deleteProduct.mockResolvedValue({ data: { deleted: true, id: productId }, status: 200, replayed: false });
    const actionResponse = await productAction(new Request(`https://app.example.test/api/v1/catalog/products/${productId}/deactivate`, { method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "product-action-01", cookie: "bms_session=session" }, body: JSON.stringify({ version: 2 }) }));
    expect(actionResponse.status).toBe(200);
    expect(mocks.setProductStatus).toHaveBeenCalledWith(productId, "deactivate", { version: 2 }, "usr_admin", "product-action-01");
    const deleteResponse = await deleteProductRoute(new Request(`https://app.example.test/api/v1/catalog/products/${productId}?version=2`, { method: "DELETE", headers: { origin: "https://app.example.test", "idempotency-key": "product-delete-01", cookie: "bms_session=session" } }));
    expect(deleteResponse.status).toBe(200);
    expect(mocks.deleteProduct).toHaveBeenCalledWith(productId, { version: 2 }, "usr_admin", "product-delete-01");
  });
});
