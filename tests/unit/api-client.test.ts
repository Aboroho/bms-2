import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest, ApiClientError } from "@/frontend/lib/api-client/client";

afterEach(() => vi.unstubAllGlobals());

describe("apiRequest", () => {
  it("sends same-origin JSON requests and returns the API envelope", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { id: "prod_1" } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest<{ id: string }>("/api/v1/products", {
      method: "POST",
      body: { title: "Everyday tote" },
      idempotencyKey: "request-1",
    })).resolves.toEqual({ data: { id: "prod_1" } });

    expect(fetchMock).toHaveBeenCalledWith("/api/v1/products", expect.objectContaining({
      method: "POST",
      credentials: "same-origin",
      body: JSON.stringify({ title: "Everyday tote" }),
      headers: expect.any(Headers),
    }));
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(headers.get("Idempotency-Key")).toBe("request-1");
  });

  it("normalizes API errors without discarding field details", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: "VERSION_CONFLICT", message: "Reload this record.", fields: { version: "stale" } },
    }), { status: 409, headers: { "Content-Type": "application/json" } })));

    await expect(apiRequest("/api/v1/orders/ord_1", { method: "PATCH", body: { version: 1 } }))
      .rejects.toMatchObject({
        name: "ApiClientError",
        status: 409,
        code: "VERSION_CONFLICT",
        fields: { version: "stale" },
      });
  });

  it("maps network failures to a safe, user-facing error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("socket details")));

    const request = apiRequest("/api/v1/auth/me");
    await expect(request).rejects.toBeInstanceOf(ApiClientError);
    await expect(request).rejects.toMatchObject({ status: 0, code: "NETWORK_ERROR" });
  });
});
