import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  listAttributes: vi.fn(),
  createAttribute: vi.fn(),
  updateAttribute: vi.fn(),
  deleteAttribute: vi.fn(),
  createAttributeValue: vi.fn(),
  updateAttributeValue: vi.fn(),
  deleteAttributeValue: vi.fn(),
  AttributeCommandError: class AttributeCommandError extends Error { constructor(readonly reason: string) { super(reason); } },
}));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/catalog/application/attribute-service", () => ({
  listAttributes: mocks.listAttributes, createAttribute: mocks.createAttribute, updateAttribute: mocks.updateAttribute,
  deleteAttribute: mocks.deleteAttribute, createAttributeValue: mocks.createAttributeValue,
  updateAttributeValue: mocks.updateAttributeValue, deleteAttributeValue: mocks.deleteAttributeValue,
  AttributeCommandError: mocks.AttributeCommandError,
}));

import { GET, POST } from "@/app/api/v1/catalog/attributes/route";
import { POST as createValue } from "@/app/api/v1/catalog/attributes/[attributeId]/values/route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSessionUser.mockResolvedValue({
    id: "usr_admin", name: "Admin", role: { id: "role_admin", name: "Administrator" },
    assignedStores: [], permissions: ["catalog_settings.manage"], mustChangePassword: false,
  });
});

describe("catalog attribute APIs", () => {
  it("lists attributes and nested values", async () => {
    mocks.listAttributes.mockResolvedValue([{ id: "att_01", name: "Color", values: [] }]);
    const response = await GET(new Request("https://app.example.test/api/v1/catalog/attributes", {
      headers: { cookie: "bms_session=session" },
    }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: [{ name: "Color" }] });
  });

  it("requires an idempotency key to create an attribute", async () => {
    const response = await POST(new Request("https://app.example.test/api/v1/catalog/attributes", {
      method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", cookie: "bms_session=session" },
      body: JSON.stringify({ name: "Size" }),
    }));
    expect(response.status).toBe(400);
    expect(mocks.createAttribute).not.toHaveBeenCalled();
  });

  it("normalizes SKU codes and rejects malformed color values before persistence", async () => {
    mocks.createAttributeValue.mockResolvedValue({ data: { value: { id: "value_01" } }, status: 201, replayed: false });
    const response = await createValue(new Request("https://app.example.test/api/v1/catalog/attributes/12345678901234567890123456/values", {
      method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "attribute-value-001", cookie: "bms_session=session" },
      body: JSON.stringify({ value: "Black", skuCode: "blk", colourHex: "#111111", position: 3 }),
    }));
    expect(response.status).toBe(201);
    expect(mocks.createAttributeValue).toHaveBeenCalledWith("12345678901234567890123456", {
      value: "Black", skuCode: "BLK", colourHex: "#111111", sortOrder: 3, status: "active",
    }, "usr_admin", "attribute-value-001");

    const invalid = await createValue(new Request("https://app.example.test/api/v1/catalog/attributes/12345678901234567890123456/values", {
      method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "attribute-value-002", cookie: "bms_session=session" },
      body: JSON.stringify({ value: "Blue", colourHex: "red" }),
    }));
    expect(invalid.status).toBe(422);
    expect(mocks.createAttributeValue).toHaveBeenCalledTimes(1);
  });
});
