import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getSessionUser: vi.fn(), listPurchases: vi.fn(), createPurchase: vi.fn(), getPurchase: vi.fn(), updatePurchase: vi.fn(), PurchaseCommandError: class PurchaseCommandError extends Error { constructor(readonly reason: string) { super(reason); } } }));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/purchasing/application/purchase-service", () => ({ listPurchases: mocks.listPurchases, createPurchase: mocks.createPurchase, getPurchase: mocks.getPurchase, updatePurchase: mocks.updatePurchase, PurchaseCommandError: mocks.PurchaseCommandError }));
import { GET, POST } from "@/app/api/v1/purchases/route";
import { PATCH } from "@/app/api/v1/purchases/[purchaseId]/route";

beforeEach(() => { vi.clearAllMocks(); mocks.getSessionUser.mockResolvedValue({ id: "usr_admin", name: "Admin", role: { id: "role_admin", name: "Administrator" }, assignedStores: [], permissions: ["purchases.view", "purchases.create", "purchases.edit", "costs.view"], mustChangePassword: false }); });
describe("purchase APIs", () => {
  it("lists purchases with pagination and administrator store scope", async () => {
    mocks.listPurchases.mockResolvedValue({ data: [], meta: { page: 1, perPage: 25, totalItems: 0, totalPages: 0 } });
    const response = await GET(new Request("https://app.example.test/api/v1/purchases", { headers: { cookie: "bms_session=session" } }));
    expect(response.status).toBe(200); expect(mocks.listPurchases).toHaveBeenCalledWith({ page: 1, perPage: 25, status: undefined, search: undefined, storeIds: undefined });
  });
  it("requires an idempotency key before creating a purchase", async () => {
    const response = await POST(new Request("https://app.example.test/api/v1/purchases", { method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", cookie: "bms_session=session" }, body: JSON.stringify({}) }));
    expect(response.status).toBe(400); expect(mocks.createPurchase).not.toHaveBeenCalled();
  });
  it("updates a draft purchase with optimistic version and idempotency", async () => {
    const purchaseId="01JGFJJZ00A1B2C3D4E5F6G7H7",storeId="01JGFJJZ00A1B2C3D4E5F6G7H8",supplierId="01JGFJJZ00A1B2C3D4E5F6G7H9",variantId="01JGFJJZ00A1B2C3D4E5F6G7J0";
    const payload={version:1,supplierId,defaultStoreId:storeId,purchaseDate:"2026-12-07",lines:[{variantId,orderedQuantity:2,unitCost:"12.50"}]};mocks.getPurchase.mockResolvedValue({defaultStore:{id:storeId}});mocks.updatePurchase.mockResolvedValue({purchase:{id:purchaseId},replayed:false});
    const response=await PATCH(new Request(`https://app.example.test/api/v1/purchases/${purchaseId}`,{method:"PATCH",headers:{origin:"https://app.example.test","content-type":"application/json","idempotency-key":"purchase-edit-001",cookie:"bms_session=session"},body:JSON.stringify(payload)}));
    expect(response.status).toBe(200);expect(mocks.updatePurchase).toHaveBeenCalledWith(purchaseId,payload,"usr_admin","purchase-edit-001");
  });
});
