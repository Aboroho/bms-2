import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getSessionUser: vi.fn(), createTransfer: vi.fn(), listTransfers: vi.fn(), getTransfer: vi.fn(), updateTransferDraft: vi.fn(), transitionTransfer: vi.fn(), TransferCommandError: class TransferCommandError extends Error { constructor(readonly reason: string) { super(reason); } } }));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/inventory/application/transfer-service", () => ({ createTransfer: mocks.createTransfer, listTransfers: mocks.listTransfers, getTransfer: mocks.getTransfer, updateTransferDraft: mocks.updateTransferDraft, transitionTransfer: mocks.transitionTransfer, TransferCommandError: mocks.TransferCommandError }));
import { POST } from "@/app/api/v1/transfers/route";
import { POST as transition } from "@/app/api/v1/transfers/[transferId]/[action]/route";

beforeEach(() => { vi.clearAllMocks(); mocks.getSessionUser.mockResolvedValue({ id: "usr_admin", name: "Admin", role: { id: "role_admin", name: "Administrator" }, assignedStores: [], permissions: ["transfers.create", "transfers.receive", "transfers.view"], mustChangePassword: false }); });
describe("transfer routes", () => {
  it("requires an idempotency key when creating a transfer draft", async () => {
    const response = await POST(new Request("https://app.example.test/api/v1/transfers", { method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", cookie: "bms_session=session" }, body: JSON.stringify({ sourceStoreId: "12345678901234567890123456", destinationStoreId: "12345678901234567890123457", lines: [{ variantId: "12345678901234567890123458", quantity: 2 }] }) }));
    expect(response.status).toBe(400); expect(mocks.createTransfer).not.toHaveBeenCalled();
  });
  it("requires explicit confirmation and delegates a transfer send", async () => {
    const transferId = "12345678901234567890123456"; mocks.getTransfer.mockResolvedValue({ transfer: { sourceStore: { publicId: "12345678901234567890123457" }, destinationStore: { publicId: "12345678901234567890123458" } } });
    mocks.transitionTransfer.mockResolvedValue({ data: { transfer: { status: "in_transit" } }, status: 200, replayed: false });
    const response = await transition(new Request(`https://app.example.test/api/v1/transfers/${transferId}/confirm`, { method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "transfer-confirm-01", cookie: "bms_session=session" }, body: JSON.stringify({ version: 2, confirmation: true }) }));
    expect(response.status).toBe(200); expect(mocks.transitionTransfer).toHaveBeenCalledWith(transferId, "confirm", { version: 2, confirmation: true }, "usr_admin", "transfer-confirm-01");
  });
});
