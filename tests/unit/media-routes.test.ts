import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getSessionUser: vi.fn(), uploadMedia: vi.fn(), getMedia: vi.fn(), deleteMedia: vi.fn(), readMediaContent: vi.fn(), validateExternalImageUrl: vi.fn() }));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/catalog/application/media-service", () => ({ uploadMedia: mocks.uploadMedia, getMedia: mocks.getMedia, deleteMedia: mocks.deleteMedia, readMediaContent: mocks.readMediaContent, validateExternalImageUrl: mocks.validateExternalImageUrl }));
import { POST } from "@/app/api/v1/media/route";
import { POST as validateUrl } from "@/app/api/v1/media/validate-url/route";

beforeEach(() => { vi.clearAllMocks(); mocks.getSessionUser.mockResolvedValue({ id: "usr_editor", name: "Editor", role: { id: "role_editor", name: "Editor" }, assignedStores: [], permissions: ["products.edit"], mustChangePassword: false }); });

describe("media routes", () => {
  it("forwards a bounded multipart image upload with idempotency", async () => {
    mocks.uploadMedia.mockResolvedValue({ data: { id: "media_01", mimeType: "image/png" }, status: 201, replayed: false });
    const form = new FormData(); form.append("file", new File([new Uint8Array([137, 80, 78, 71])], "shoe.png", { type: "image/png" }));
    const response = await POST(new Request("https://app.example.test/api/v1/media", { method: "POST", headers: { origin: "https://app.example.test", "idempotency-key": "media-upload-001", cookie: "bms_session=session" }, body: form }));
    expect(response.status).toBe(201);
    expect(mocks.uploadMedia).toHaveBeenCalledWith(expect.objectContaining({ fileName: "shoe.png", claimedType: "image/png", bytes: expect.any(Uint8Array) }), "usr_editor", "media-upload-001");
  });

  it("validates external image URLs without fetching them", async () => {
    mocks.validateExternalImageUrl.mockReturnValue("https://images.example.test/photo.png");
    const response = await validateUrl(new Request("https://app.example.test/api/v1/media/validate-url", { method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", cookie: "bms_session=session" }, body: JSON.stringify({ url: "https://images.example.test/photo.png" }) }));
    expect(response.status).toBe(200); await expect(response.json()).resolves.toMatchObject({ data: { validated: true, contentFetched: false } });
  });
});
