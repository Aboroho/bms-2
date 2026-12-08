import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getSessionUser: vi.fn(), listSuppliers: vi.fn(), createSupplier: vi.fn(), getSupplier: vi.fn(), updateSupplier: vi.fn(), archiveSupplier: vi.fn(), deleteSupplier: vi.fn(), SupplierCommandError: class SupplierCommandError extends Error { constructor(readonly reason: string) { super(reason); } } }));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/purchasing/application/supplier-service", () => ({ listSuppliers: mocks.listSuppliers, createSupplier: mocks.createSupplier, getSupplier: mocks.getSupplier, updateSupplier: mocks.updateSupplier, archiveSupplier: mocks.archiveSupplier, deleteSupplier: mocks.deleteSupplier, SupplierCommandError: mocks.SupplierCommandError }));
import { GET, POST } from "@/app/api/v1/suppliers/route";

beforeEach(() => { vi.clearAllMocks(); mocks.getSessionUser.mockResolvedValue({ id: "usr_admin", name: "Admin", role: { id: "role_admin", name: "Administrator" }, assignedStores: [], permissions: ["suppliers.view", "suppliers.manage"], mustChangePassword: false }); });
describe("supplier APIs", () => {
  it("lists suppliers with bounded pagination", async () => {
    mocks.listSuppliers.mockResolvedValue({ data: [], meta: { page: 1, perPage: 25, totalItems: 0, totalPages: 0 } });
    const response = await GET(new Request("https://app.example.test/api/v1/suppliers?page=1", { headers: { cookie: "bms_session=session" } }));
    expect(response.status).toBe(200); expect(mocks.listSuppliers).toHaveBeenCalledWith({ search: undefined, status: undefined, page: 1, perPage: 25 });
  });
  it("requires an idempotency key before creating a supplier", async () => {
    const response = await POST(new Request("https://app.example.test/api/v1/suppliers", { method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", cookie: "bms_session=session" }, body: JSON.stringify({ name: "Example Supplies" }) }));
    expect(response.status).toBe(400); expect(mocks.createSupplier).not.toHaveBeenCalled();
  });
});
