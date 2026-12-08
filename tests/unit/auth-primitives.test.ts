import { describe, expect, it } from "vitest";
import { createSessionToken, hashSessionToken } from "@/backend/modules/access-control/domain/session-token";
import {
  assertSameOrigin,
  expiredSessionCookie,
  readSessionCookie,
  sessionCookie,
} from "@/backend/modules/access-control/transport/session-cookie";
import { ApiHttpError } from "@/backend/shared/transport/api-handler";

describe("session primitives", () => {
  it("creates an opaque token and stores only a deterministic SHA-256 digest", () => {
    const first = createSessionToken();
    const second = createSessionToken();

    expect(first.token).not.toBe(second.token);
    expect(first.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(first.tokenHash).toBe(hashSessionToken(first.token));
    expect(first.tokenHash).not.toBe(first.token);
  });

  it("reads the session cookie without confusing similarly named cookies", () => {
    const request = new Request("https://example.test/api/v1/auth/me", {
      headers: { cookie: "theme=dark; bms_session=opaque-token; bms_session_extra=nope" },
    });
    expect(readSessionCookie(request)).toBe("opaque-token");
    expect(readSessionCookie(new Request("https://example.test"))).toBeUndefined();
  });

  it("sets HttpOnly, SameSite=Lax cookies and clears the cookie on logout", () => {
    expect(sessionCookie("secret-token", 60)).toContain("HttpOnly; SameSite=Lax; Max-Age=60");
    expect(expiredSessionCookie()).toContain("Max-Age=0");
  });

  it("rejects absent and cross-origin write origins", () => {
    expect(() => assertSameOrigin(new Request("https://example.test/api/v1/auth/logout")))
      .toThrowError(ApiHttpError);
    expect(() => assertSameOrigin(new Request("https://example.test/api/v1/auth/logout", {
      method: "POST",
      headers: { origin: "https://attacker.test" },
    }))).toThrowError(ApiHttpError);
    expect(() => assertSameOrigin(new Request("https://example.test/api/v1/auth/logout", {
      method: "POST",
      headers: { origin: "https://example.test" },
    }))).not.toThrow();
  });
});
