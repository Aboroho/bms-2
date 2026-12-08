import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiHttpError, apiSuccessResponse, withApiErrors } from "@/backend/shared/transport/api-handler";

afterEach(() => vi.restoreAllMocks());

describe("API response boundary", () => {
  it("returns the standard success envelope and request ID", async () => {
    const response = apiSuccessResponse({ value: "ok" }, "req-test", { page: 1 });

    expect(response.status).toBe(200);
    expect(response.headers.get("X-Request-Id")).toBe("req-test");
    await expect(response.json()).resolves.toEqual({
      data: { value: "ok" },
      meta: { requestId: "req-test", page: 1 },
    });
  });

  it("maps expected application errors to the stable error contract", async () => {
    const handler = withApiErrors(async () => {
      throw new ApiHttpError(422, "VALIDATION_ERROR", "Check the submitted fields.", { name: "Required" });
    });
    const response = await handler(new Request("https://example.test/api/v1/example"));
    const body = await response.json();

    expect(response.status).toBe(422);
    expect(response.headers.get("X-Request-Id")).toBe(body.error.requestId);
    expect(body.error).toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Check the submitted fields.",
      fields: { name: "Required" },
    });
  });

  it("hides unexpected exception details from clients and logs only safe identifiers", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const handler = withApiErrors(async () => {
      throw new Error("SQL password=secret; SELECT private_data");
    });
    const response = await handler(new Request("https://example.test/api/v1/example"));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(JSON.stringify(body)).not.toContain("private_data");
    expect(log).toHaveBeenCalledWith("Unhandled API request failure", expect.objectContaining({
      requestId: body.error.requestId,
      errorType: "Error",
    }));
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
  });
});
