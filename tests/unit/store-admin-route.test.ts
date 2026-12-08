import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  getStoreDetail: vi.fn(),
  updateStore: vi.fn(),
  StoreAdminError: class StoreAdminError extends Error {
    constructor(readonly reason: string) { super(reason); }
  },
}));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/settings/application/store-admin-service", () => ({
  getStoreDetail: mocks.getStoreDetail,
  updateStore: mocks.updateStore,
  StoreAdminError: mocks.StoreAdminError,
}));

import { GET, PATCH } from "@/app/api/v1/stores/[storeId]/route";
import { POST as activate } from "@/app/api/v1/stores/[storeId]/activate/route";
import { POST as deactivate } from "@/app/api/v1/stores/[storeId]/deactivate/route";

const admin = {
  id: "usr_admin",
  name: "Admin",
  role: { id: "role_admin", name: "Administrator" },
  assignedStores: [],
  permissions: ["settings.manage"],
  mustChangePassword: false,
};
const storeId = "12345678901234567890123456";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSessionUser.mockResolvedValue(admin);
});

describe("store administration routes", () => {
  it("lets a signed-in user read only a visible active store", async () => {
    mocks.getStoreDetail.mockResolvedValue({ id: storeId, name: "Dhaka", status: "active" });
    const response = await GET(new Request(`https://app.example.test/api/v1/stores/${storeId}`, {
      headers: { cookie: "bms_session=session" },
    }));
    expect(response.status).toBe(200);
    expect(mocks.getStoreDetail).toHaveBeenCalledWith(storeId);
  });

  it("patches store details using a version and idempotency key", async () => {
    const input = { version: 2, name: "Dhaka Main", code: "DHK", type: "store", address: null, phone: null, status: "active" };
    mocks.updateStore.mockResolvedValue({ data: { store: { id: storeId, ...input, version: 3 } }, status: 200, replayed: false });
    const response = await PATCH(new Request(`https://app.example.test/api/v1/stores/${storeId}`, {
      method: "PATCH",
      headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "store-update-0001", cookie: "bms_session=session" },
      body: JSON.stringify(input),
    }));
    expect(response.status).toBe(200);
    expect(mocks.updateStore).toHaveBeenCalledWith(storeId, expect.objectContaining({ code: "DHK", version: 2 }), "usr_admin", "store-update-0001");
  });

  it("routes activation through versioned idempotent service and handles final-store guard", async () => {
    mocks.updateStore.mockResolvedValue({ data: { store: { id: storeId, status: "active", version: 3 } }, status: 200, replayed: false });
    const activated = await activate(new Request(`https://app.example.test/api/v1/stores/${storeId}/activate`, {
      method: "POST",
      headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "store-activate-01", cookie: "bms_session=session" },
      body: JSON.stringify({ version: 2 }),
    }));
    expect(activated.status).toBe(200);
    expect(mocks.updateStore).toHaveBeenCalledWith(storeId, { version: 2, status: "active" }, "usr_admin", "store-activate-01", `POST:/api/v1/stores/${storeId}/activate`);

    mocks.updateStore.mockRejectedValue(new mocks.StoreAdminError("LAST_ACTIVE_STORE"));
    const deactivated = await deactivate(new Request(`https://app.example.test/api/v1/stores/${storeId}/deactivate`, {
      method: "POST",
      headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "store-deactivate-01", cookie: "bms_session=session" },
      body: JSON.stringify({ version: 2 }),
    }));
    expect(deactivated.status).toBe(409);
    expect(mocks.updateStore).toHaveBeenCalledTimes(2);
  });
});
