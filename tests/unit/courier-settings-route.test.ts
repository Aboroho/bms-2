import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(), listCourierProviders: vi.fn(), createCourierProvider: vi.fn(),
  updateCourierProvider: vi.fn(), testCourierConnection: vi.fn(), getCourierWebhookInfo: vi.fn(),
}));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/couriers/application/courier-settings-service", () => ({
  listCourierProviders: mocks.listCourierProviders,
  createCourierProvider: mocks.createCourierProvider,
  updateCourierProvider: mocks.updateCourierProvider,
  testCourierConnection: mocks.testCourierConnection,
  getCourierWebhookInfo: mocks.getCourierWebhookInfo,
  CourierSettingsError: class CourierSettingsError extends Error { constructor(readonly reason: string) { super(reason); } },
}));
import { GET, POST } from "@/app/api/v1/settings/couriers/route";
import { PATCH } from "@/app/api/v1/settings/couriers/[providerId]/route";
import { POST as testConnection } from "@/app/api/v1/settings/couriers/[providerId]/test-connection/route";
import { GET as webhookInfo } from "@/app/api/v1/settings/couriers/[providerId]/webhook-info/route";

const admin = { id: "usr_admin", name: "Admin", role: { id: "role_admin", name: "Administrator" }, assignedStores: [], permissions: ["settings.manage"], mustChangePassword: false };
const originHeaders = { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "courier-config-0001", cookie: "bms_session=session" };
beforeEach(() => { vi.clearAllMocks(); mocks.getSessionUser.mockResolvedValue(admin); });

describe("courier settings API", () => {
  it("lists only masked provider configuration", async () => {
    mocks.listCourierProviders.mockResolvedValue([{ id: "01ABC", code: "steadfast", name: "Steadfast", status: "active", settings: {}, hasCredentials: true, version: 1 }]);
    const response = await GET(new Request("https://app.example.test/api/v1/settings/couriers", { headers: { cookie: "bms_session=session" } }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.data[0]).toMatchObject({ code: "steadfast", hasCredentials: true });
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  it("requires same-origin and idempotency for provider creation, then accepts separate write-only credentials", async () => {
    mocks.createCourierProvider.mockResolvedValue({ data: { id: "01ABC", code: "steadfast", hasCredentials: true, version: 1 }, status: 201, replayed: false });
    const payload = { code: "steadfast", name: "Steadfast", status: "active", settings: { baseUrl: "https://courier.example.test" }, credentials: { apiKey: "not-returned" } };
    const crossOrigin = await POST(new Request("https://app.example.test/api/v1/settings/couriers", { method: "POST", headers: { ...originHeaders, origin: "https://evil.example" }, body: JSON.stringify(payload) }));
    expect(crossOrigin.status).toBe(403);
    expect(mocks.createCourierProvider).not.toHaveBeenCalled();
    const response = await POST(new Request("https://app.example.test/api/v1/settings/couriers", { method: "POST", headers: originHeaders, body: JSON.stringify(payload) }));
    expect(response.status).toBe(201);
    expect(mocks.createCourierProvider).toHaveBeenCalledWith(payload, admin.id, "courier-config-0001");
    expect(await response.text()).not.toContain("not-returned");
  });

  it("rejects credentials accidentally placed in readable settings", async () => {
    const response = await POST(new Request("https://app.example.test/api/v1/settings/couriers", { method: "POST", headers: originHeaders, body: JSON.stringify({ code: "steadfast", name: "Steadfast", status: "active", settings: { apiToken: "secret" } }) }));
    expect(response.status).toBe(422);
    expect(mocks.createCourierProvider).not.toHaveBeenCalled();
  });

  it("exposes explicit unsupported adapter result and webhook metadata routes", async () => {
    mocks.testCourierConnection.mockResolvedValue({ providerId: "01ABC", tested: false, successful: false, reason: "No provider connection adapter is configured." });
    mocks.getCourierWebhookInfo.mockResolvedValue({ providerCode: "steadfast", webhookUrl: "https://app.example.test/api/v1/webhooks/couriers/steadfast", recentEvents: [] });
    const testResponse = await testConnection(new Request("https://app.example.test/api/v1/settings/couriers/01ABC/test-connection", { method: "POST", headers: { cookie: "bms_session=session", origin: "https://app.example.test" } }));
    expect(testResponse.status).toBe(200);
    await expect(testResponse.json()).resolves.toMatchObject({ data: { tested: false, successful: false } });
    const infoResponse = await webhookInfo(new Request("https://app.example.test/api/v1/settings/couriers/01ABC/webhook-info", { headers: { cookie: "bms_session=session" } }));
    expect(infoResponse.status).toBe(200);
    await expect(infoResponse.json()).resolves.toMatchObject({ data: { providerCode: "steadfast", recentEvents: [] } });
  });

  it("updates providers with optimistic version and idempotency", async () => {
    mocks.updateCourierProvider.mockResolvedValue({ data: { id: "01ABC", version: 3 }, status: 200, replayed: false });
    const payload = { version: 2, code: "steadfast", name: "Steadfast BD", status: "active", settings: {}, clearCredentials: false };
    const response = await PATCH(new Request("https://app.example.test/api/v1/settings/couriers/01ABC", { method: "PATCH", headers: originHeaders, body: JSON.stringify(payload) }));
    expect(response.status).toBe(200);
    expect(mocks.updateCourierProvider).toHaveBeenCalledWith("01ABC", payload, admin.id, "courier-config-0001");
  });
});
