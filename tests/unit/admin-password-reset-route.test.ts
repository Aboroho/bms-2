import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  resetUserPasswordByAdmin: vi.fn(),
}));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/access-control/application/admin-password-reset-service", () => ({
  resetUserPasswordByAdmin: mocks.resetUserPasswordByAdmin,
  AdminPasswordResetError: class AdminPasswordResetError extends Error {
    constructor(readonly reason: string) { super(reason); }
  },
}));

import { POST } from "@/app/api/v1/admin/users/[userId]/reset-password/route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSessionUser.mockResolvedValue({
    id: "usr_admin",
    name: "Admin",
    role: { id: "role_admin", name: "Administrator" },
    assignedStores: [],
    permissions: ["users.manage"],
    mustChangePassword: false,
  });
});

describe("admin password reset API", () => {
  it("requires idempotency and same-origin context before resetting credentials", async () => {
    const response = await POST(new Request("https://app.example.test/api/v1/admin/users/12345678901234567890123456/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: "bms_session=session" },
      body: JSON.stringify({ version: 1, temporaryPassword: "a-secure-temp-password" }),
    }));
    expect(response.status).toBe(403);
    expect(mocks.resetUserPasswordByAdmin).not.toHaveBeenCalled();
  });

  it("sets a new temporary credential without returning or persisting it in the response", async () => {
    const temporaryPassword = "another-secure-temp-password";
    mocks.resetUserPasswordByAdmin.mockResolvedValue({
      data: { user: { id: "12345678901234567890123456", mustChangePassword: true, version: 2 } },
      status: 200,
      replayed: false,
    });
    const response = await POST(new Request("https://app.example.test/api/v1/admin/users/12345678901234567890123456/reset-password", {
      method: "POST",
      headers: {
        origin: "https://app.example.test",
        "content-type": "application/json",
        "idempotency-key": "admin-reset-password-001",
        cookie: "bms_session=session",
      },
      body: JSON.stringify({ version: 1, temporaryPassword }),
    }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.data.user.mustChangePassword).toBe(true);
    expect(JSON.stringify(body)).not.toContain(temporaryPassword);
    expect(mocks.resetUserPasswordByAdmin).toHaveBeenCalledWith(
      "12345678901234567890123456",
      { version: 1, temporaryPassword },
      "usr_admin",
      "admin-reset-password-001",
    );
  });
});
