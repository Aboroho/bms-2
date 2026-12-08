import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
  loginUser: vi.fn(),
  getSessionUser: vi.fn(),
  revokeSession: vi.fn(),
  changePassword: vi.fn(),
  AuthenticationError: class AuthenticationError extends Error {},
  PasswordChangeError: class PasswordChangeError extends Error {
    constructor(readonly reason: string) { super(reason); }
  },
}));

vi.mock("@/backend/modules/access-control/application/auth-service", () => authMocks);

import { POST as login } from "@/app/api/v1/auth/login/route";
import { GET as me } from "@/app/api/v1/auth/me/route";
import { POST as logout } from "@/app/api/v1/auth/logout/route";
import { POST as changePassword } from "@/app/api/v1/auth/change-password/route";

const sameOrigin = { origin: "https://app.example.test" };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("authentication HTTP routes", () => {
  it("rejects cross-origin login attempts before checking credentials", async () => {
    const response = await login(new Request("https://app.example.test/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://attacker.example" },
      body: JSON.stringify({ usernameOrEmail: "a", password: "b" }),
    }));

    expect(response.status).toBe(403);
    expect(authMocks.loginUser).not.toHaveBeenCalled();
  });

  it("validates login input and returns a secure session cookie on success", async () => {
    authMocks.loginUser.mockResolvedValue({
      user: { id: "usr_public", name: "Staff", role: { id: "role_public", name: "Sales" }, assignedStores: [], permissions: [], mustChangePassword: false },
      sessionToken: "opaque-token",
      expiresAt: new Date("2026-12-08T20:00:00Z"),
    });

    const invalid = await login(new Request("https://app.example.test/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", ...sameOrigin },
      body: JSON.stringify({ usernameOrEmail: "", password: "" }),
    }));
    expect(invalid.status).toBe(422);
    expect(authMocks.loginUser).not.toHaveBeenCalled();

    const response = await login(new Request("https://app.example.test/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", ...sameOrigin },
      body: JSON.stringify({ usernameOrEmail: " staff@example.test ", password: "long-enough" }),
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.user.id).toBe("usr_public");
    expect(response.headers.get("set-cookie")).toContain("bms_session=opaque-token");
    expect(response.headers.get("set-cookie")).toContain("HttpOnly; SameSite=Lax");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(authMocks.loginUser).toHaveBeenCalledWith("staff@example.test", "long-enough");
  });

  it("allows forced-password accounts to change their password through the protected endpoint", async () => {
    authMocks.getSessionUser.mockResolvedValue({
      id: "usr_public",
      name: "Staff",
      role: { id: "role_public", name: "Sales" },
      assignedStores: [],
      permissions: [],
      mustChangePassword: true,
    });
    authMocks.changePassword.mockResolvedValue(undefined);

    const response = await changePassword(new Request("https://app.example.test/api/v1/auth/change-password", {
      method: "POST",
      headers: { "content-type": "application/json", ...sameOrigin, cookie: "bms_session=session-token" },
      body: JSON.stringify({ currentPassword: "temporary-password", newPassword: "a-new-strong-password" }),
    }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { passwordChanged: true } });
    expect(authMocks.changePassword).toHaveBeenCalledWith(
      "usr_public", "temporary-password", "a-new-strong-password", "session-token",
    );
  });

  it("requires an active session for me and logout", async () => {
    authMocks.getSessionUser.mockResolvedValue(null);
    const meResponse = await me(new Request("https://app.example.test/api/v1/auth/me"));
    expect(meResponse.status).toBe(401);

    const logoutResponse = await logout(new Request("https://app.example.test/api/v1/auth/logout", {
      method: "POST",
      headers: { ...sameOrigin, cookie: "bms_session=expired-token" },
    }));
    expect(logoutResponse.status).toBe(401);
    expect(authMocks.revokeSession).not.toHaveBeenCalled();
  });
});
