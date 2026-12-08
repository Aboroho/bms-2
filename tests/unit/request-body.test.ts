import { describe, expect, it } from "vitest";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
import { ApiHttpError } from "@/backend/shared/transport/api-handler";

describe("bounded request body reader", () => {
  it("reads small UTF-8 request bodies", async () => {
    const body = await readUtf8Body(new Request("https://example.test", { method: "POST", body: "{\"name\":\"shoe\"}" }), 64);
    expect(body).toBe('{"name":"shoe"}');
  });

  it("rejects declared and streamed bodies over the configured limit", async () => {
    await expect(readUtf8Body(new Request("https://example.test", {
      method: "POST",
      headers: { "content-length": "100" },
      body: "{}",
    }), 16)).rejects.toMatchObject({ status: 413, code: "REQUEST_TOO_LARGE" });

    await expect(readUtf8Body(new Request("https://example.test", {
      method: "POST",
      body: "a".repeat(32),
    }), 16)).rejects.toBeInstanceOf(ApiHttpError);
  });
});
