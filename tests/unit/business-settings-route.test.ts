import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  getBusinessSettings: vi.fn(),
  updateBusinessSettings: vi.fn(),
}));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/settings/application/business-settings-service", () => ({
  getBusinessSettings: mocks.getBusinessSettings,
  updateBusinessSettings: mocks.updateBusinessSettings,
  BusinessSettingsError: class BusinessSettingsError extends Error {
    constructor(readonly reason: string) { super(reason); }
  },
}));

import { GET, PATCH } from "@/app/api/v1/settings/business/route";

const admin = {
  id: "usr_admin",
  name: "Admin",
  role: { id: "role_admin", name: "Administrator" },
  assignedStores: [],
  permissions: ["settings.manage"],
  mustChangePassword: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSessionUser.mockResolvedValue(admin);
});

describe("business settings API", () => {
  it("returns fixed currency and timezone with the editable business profile", async () => {
    mocks.getBusinessSettings.mockResolvedValue({
      businessName: "Example Footwear",
      legalName: null,
      phone: null,
      email: null,
      address: null,
      logoMediaId: null,
      currencyCode: "BDT",
      timezone: "Asia/Dhaka",
      dateFormat: "DD MMM YYYY, hh:mm A",
      version: 1,
    });
    const response = await GET(new Request("https://app.example.test/api/v1/settings/business", {
      headers: { cookie: "bms_session=session" },
    }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { business: {
      currencyCode: "BDT", timezone: "Asia/Dhaka", version: 1,
    } } });
  });

  it("requires same-origin, idempotent updates and keeps currency/timezone immutable", async () => {
    const input = {
      version: 2,
      businessName: "Example Footwear Ltd",
      legalName: "Example Footwear Limited",
      phone: null,
      email: "contact@example.test",
      address: "Dhaka",
      logoMediaId: null,
    };
    mocks.updateBusinessSettings.mockResolvedValue({
      data: { business: { ...input, currencyCode: "BDT", timezone: "Asia/Dhaka", dateFormat: "DD MMM YYYY, hh:mm A", version: 3 } },
      status: 200,
      replayed: false,
    });
    const response = await PATCH(new Request("https://app.example.test/api/v1/settings/business", {
      method: "PATCH",
      headers: {
        origin: "https://app.example.test",
        "content-type": "application/json",
        "idempotency-key": "business-settings-0001",
        cookie: "bms_session=session",
      },
      body: JSON.stringify(input),
    }));
    expect(response.status).toBe(200);
    expect(mocks.updateBusinessSettings).toHaveBeenCalledWith(input, "usr_admin", "business-settings-0001");

    const mutableCurrency = await PATCH(new Request("https://app.example.test/api/v1/settings/business", {
      method: "PATCH",
      headers: {
        origin: "https://app.example.test",
        "content-type": "application/json",
        "idempotency-key": "business-settings-0002",
        cookie: "bms_session=session",
      },
      body: JSON.stringify({ ...input, currencyCode: "USD" }),
    }));
    expect(mutableCurrency.status).toBe(422);
    expect(mocks.updateBusinessSettings).toHaveBeenCalledTimes(1);
  });
});
