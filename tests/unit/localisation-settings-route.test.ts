import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  getLocalisationSettings: vi.fn(),
  updateLocalisationSettings: vi.fn(),
}));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/settings/application/localisation-settings-service", () => ({
  getLocalisationSettings: mocks.getLocalisationSettings,
  updateLocalisationSettings: mocks.updateLocalisationSettings,
  LocalisationSettingsError: class LocalisationSettingsError extends Error {
    constructor(readonly reason: string) { super(reason); }
  },
}));

import { GET, PATCH } from "@/app/api/v1/settings/localisation/route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSessionUser.mockResolvedValue({
    id: "usr_admin", name: "Admin", role: { id: "role_admin", name: "Administrator" },
    assignedStores: [], permissions: ["settings.manage"], mustChangePassword: false,
  });
});

describe("localisation settings API", () => {
  it("returns the selected formats and available choices while keeping currency and timezone fixed", async () => {
    mocks.getLocalisationSettings.mockResolvedValue({
      dateFormat: "DD MMM YYYY, hh:mm A", numberFormat: "en-BD", currencyCode: "BDT", timezone: "Asia/Dhaka",
      version: 1, availableDateFormats: ["DD MMM YYYY, hh:mm A"], availableNumberFormats: ["en-BD"],
    });
    const response = await GET(new Request("https://app.example.test/api/v1/settings/localisation", {
      headers: { cookie: "bms_session=session" },
    }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { localisation: {
      numberFormat: "en-BD", currencyCode: "BDT", timezone: "Asia/Dhaka",
    } } });
  });

  it("updates only supported formats with same-origin, idempotency, and version controls", async () => {
    const input = { version: 4, dateFormat: "YYYY-MM-DD", numberFormat: "en-IN" };
    mocks.updateLocalisationSettings.mockResolvedValue({
      data: { localisation: { ...input, currencyCode: "BDT", timezone: "Asia/Dhaka", version: 5 } },
      status: 200,
      replayed: false,
    });
    const good = await PATCH(new Request("https://app.example.test/api/v1/settings/localisation", {
      method: "PATCH",
      headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "localisation-update-01", cookie: "bms_session=session" },
      body: JSON.stringify(input),
    }));
    expect(good.status).toBe(200);
    expect(mocks.updateLocalisationSettings).toHaveBeenCalledWith(input, "usr_admin", "localisation-update-01");

    const invalid = await PATCH(new Request("https://app.example.test/api/v1/settings/localisation", {
      method: "PATCH",
      headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "localisation-update-02", cookie: "bms_session=session" },
      body: JSON.stringify({ ...input, numberFormat: "../../unsafe" }),
    }));
    expect(invalid.status).toBe(422);
    expect(mocks.updateLocalisationSettings).toHaveBeenCalledTimes(1);
  });
});
