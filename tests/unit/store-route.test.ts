import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  createStore: vi.fn(),
  listVisibleStores: vi.fn(),
  StoreCreationError: class StoreCreationError extends Error {
    constructor(readonly reason: string) { super(reason); }
  },
}));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/settings/application/store-command-service", () => ({
  createStore: mocks.createStore,
  StoreCreationError: mocks.StoreCreationError,
}));
vi.mock("@/backend/modules/settings/application/store-query-service", () => ({ listVisibleStores: mocks.listVisibleStores }));

import { GET, POST } from "@/app/api/v1/stores/route";

const actor = {
  id: "usr_admin",
  name: "Administrator",
  role: { id: "role_admin", name: "Administrator" },
  assignedStores: [],
  permissions: ["settings.manage"],
  mustChangePassword: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSessionUser.mockResolvedValue(actor);
});

describe("store API", () => {
  it("lists stores through authenticated context", async () => {
    mocks.listVisibleStores.mockResolvedValue([{ id: "store_public", name: "Dhaka" }]);
    const response = await GET(new Request("https://app.example.test/api/v1/stores", {
      headers: { cookie: "bms_session=session" },
    }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: [{ id: "store_public" }] });
    expect(mocks.listVisibleStores).toHaveBeenCalledWith(actor);
  });

  it("requires idempotency for store creation and persists validated public data", async () => {
    const body = { name: "Dhaka Store", code: "DHK", type: "store" };
    const missingKey = await POST(new Request("https://app.example.test/api/v1/stores", {
      method: "POST",
      headers: { origin: "https://app.example.test", "content-type": "application/json", cookie: "bms_session=session" },
      body: JSON.stringify(body),
    }));
    expect(missingKey.status).toBe(400);
    expect(mocks.createStore).not.toHaveBeenCalled();

    mocks.createStore.mockResolvedValue({
      store: { id: "store_public", ...body, address: null, phone: null, status: "active", version: 1 },
      status: 201,
      replayed: false,
    });
    const response = await POST(new Request("https://app.example.test/api/v1/stores", {
      method: "POST",
      headers: {
        origin: "https://app.example.test",
        "content-type": "application/json",
        "idempotency-key": "create-store-0001",
        cookie: "bms_session=session",
      },
      body: JSON.stringify(body),
    }));
    expect(response.status).toBe(201);
    expect(mocks.createStore).toHaveBeenCalledWith(expect.objectContaining(body), "usr_admin", "create-store-0001");
  });
});
