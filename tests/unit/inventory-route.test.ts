import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getSessionUser: vi.fn(), createAdjustment: vi.fn(), getVariantStock: vi.fn(), listVariantMovements: vi.fn(), listInventory: vi.fn(), inventorySummary: vi.fn(), listActiveInventoryStores: vi.fn(), listAdjustments: vi.fn(), getAdjustment: vi.fn(), InventoryCommandError: class InventoryCommandError extends Error { constructor(readonly reason: string) { super(reason); } } }));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/inventory/application/inventory-service", () => ({ createAdjustment: mocks.createAdjustment, getVariantStock: mocks.getVariantStock, listVariantMovements: mocks.listVariantMovements, listInventory: mocks.listInventory, inventorySummary: mocks.inventorySummary, listActiveInventoryStores: mocks.listActiveInventoryStores, listAdjustments: mocks.listAdjustments, getAdjustment: mocks.getAdjustment, InventoryCommandError: mocks.InventoryCommandError }));
import { POST } from "@/app/api/v1/inventory/adjustments/route";
import { GET as getStock } from "@/app/api/v1/inventory/variants/[variantId]/route";
import { GET as getStockHint } from "@/app/api/v1/inventory/variants/[variantId]/stock/route";
import { GET as getInventory } from "@/app/api/v1/inventory/route";
import { GET as getSummary } from "@/app/api/v1/inventory/summary/route";
import { GET as listAdjustmentHistory } from "@/app/api/v1/inventory/adjustments/route";

beforeEach(() => { vi.clearAllMocks(); mocks.getSessionUser.mockResolvedValue({ id: "usr_admin", name: "Admin", role: { id: "role_admin", name: "Administrator" }, assignedStores: [], permissions: ["inventory.view", "inventory.adjust", "inventory.override"], mustChangePassword: false }); });

describe("inventory routes", () => {
  it("requires an idempotency key for adjustments", async () => {
    const response = await POST(new Request("https://app.example.test/api/v1/inventory/adjustments", { method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", cookie: "bms_session=session" }, body: JSON.stringify({ storeId: "12345678901234567890123456", variantId: "12345678901234567890123457", bucket: "on_hand", direction: "increase", quantity: 1, reason: "count_correction" }) }));
    expect(response.status).toBe(400); expect(mocks.createAdjustment).not.toHaveBeenCalled();
  });
  it("creates an authorized store adjustment with the idempotency key", async () => {
    const payload = { storeId: "12345678901234567890123456", variantId: "12345678901234567890123457", bucket: "on_hand", direction: "increase", quantity: 2, reason: "count_correction" };
    mocks.createAdjustment.mockResolvedValue({ data: { adjustmentNumber: "ADJ-000001" }, status: 201, replayed: false });
    const response = await POST(new Request("https://app.example.test/api/v1/inventory/adjustments", { method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "inventory-adjust-001", cookie: "bms_session=session" }, body: JSON.stringify(payload) }));
    expect(response.status).toBe(201); expect(mocks.createAdjustment).toHaveBeenCalledWith(payload, "usr_admin", "inventory-adjust-001");
  });
  it("serves filtered inventory and cost-aware summary queries", async () => {
    mocks.listInventory.mockResolvedValue({ data: [], meta: { page: 1, perPage: 25, totalItems: 0, totalPages: 0 } });
    mocks.inventorySummary.mockResolvedValue({ onHandUnits: 0, availableUnits: 0 });
    const listResponse = await getInventory(new Request("https://app.example.test/api/v1/inventory?stockStatus=low&page=1", { headers: { cookie: "bms_session=session" } }));
    const summaryResponse = await getSummary(new Request("https://app.example.test/api/v1/inventory/summary", { headers: { cookie: "bms_session=session" } }));
    expect(listResponse.status).toBe(200); expect(summaryResponse.status).toBe(200);
    expect(mocks.listInventory).toHaveBeenCalledWith(expect.objectContaining({ stockStatus: ["low"], includeCosts: false }));
    expect(mocks.inventorySummary).toHaveBeenCalledWith(expect.objectContaining({ includeCosts: false }));
  });
  it("lists adjustment history as read-only", async () => {
    mocks.listAdjustments.mockResolvedValue({ data: [], meta: { page: 1, perPage: 25, totalItems: 0, totalPages: 0 } });
    const response = await listAdjustmentHistory(new Request("https://app.example.test/api/v1/inventory/adjustments", { headers: { cookie: "bms_session=session" } }));
    expect(response.status).toBe(200); expect(mocks.listAdjustments).toHaveBeenCalledWith(expect.objectContaining({ page: 1, perPage: 25 }));
  });
  it("returns per-store stock buckets for a variant", async () => {
    const variantId = "12345678901234567890123457"; mocks.getVariantStock.mockResolvedValue([{ variantId, storeId: "12345678901234567890123456", available: 3 }]);
    const response = await getStock(new Request(`https://app.example.test/api/v1/inventory/variants/${variantId}`, { headers: { cookie: "bms_session=session" } }));
    expect(response.status).toBe(200); expect(mocks.getVariantStock).toHaveBeenCalledWith(variantId, undefined);
  });
  it("serves the documented stock hint path scoped to a store", async () => {
    const variantId="12345678901234567890123457",storeId="12345678901234567890123456";mocks.getVariantStock.mockResolvedValue([{variantId,storeId,available:0}]);
    const response=await getStockHint(new Request(`https://app.example.test/api/v1/inventory/variants/${variantId}/stock?storeId=${storeId}`,{headers:{cookie:"bms_session=session"}}));
    expect(response.status).toBe(200);expect(mocks.getVariantStock).toHaveBeenCalledWith(variantId,storeId);
  });
});
