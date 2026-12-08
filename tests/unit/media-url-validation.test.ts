import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { validateExternalImageUrl } from "@/backend/modules/catalog/application/media-service";

describe("external media URL validation", () => {
  it("accepts public HTTP(S) URLs and normalizes them", () => {
    expect(validateExternalImageUrl("https://cdn.example.com/items/front.webp")).toBe("https://cdn.example.com/items/front.webp");
  });
  it.each(["file:///etc/passwd", "http://localhost/image.png", "http://127.0.0.1/image.png", "http://10.0.0.5/image.png", "http://user:pass@example.com/image.png", "http://service.local/image.png"]) ("rejects unsafe URL %s", (url) => {
    expect(() => validateExternalImageUrl(url)).toThrow();
  });
});
