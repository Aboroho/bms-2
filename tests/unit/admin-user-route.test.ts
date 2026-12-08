import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  createUser: vi.fn(),
  listUsers: vi.fn(),
  getUserDetail: vi.fn(),
  updateUser: vi.fn(),
  signOutUserEverywhere: vi.fn(),
  UserAdminCommandError: class UserAdminCommandError extends Error {
    constructor(readonly reason: string) { super(reason); }
  },
  UserCreationError: class UserCreationError extends Error {
    constructor(readonly reason: string) { super(reason); }
  },
}));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/access-control/application/user-command-service", () => ({
  createUser: mocks.createUser,
  UserCreationError: mocks.UserCreationError,
}));
vi.mock("@/backend/modules/access-control/application/user-admin-command-service", () => ({
  updateUser: mocks.updateUser,
  signOutUserEverywhere: mocks.signOutUserEverywhere,
  UserAdminCommandError: mocks.UserAdminCommandError,
}));
vi.mock("@/backend/modules/access-control/application/user-query-service", () => ({ 
  listUsers: mocks.listUsers,
  getUserDetail: mocks.getUserDetail,
}));

import { POST } from "@/app/api/v1/admin/users/route";
import { GET as getUser, PATCH as patchUser } from "@/app/api/v1/admin/users/[userId]/route";
import { POST as signOutEverywhere } from "@/app/api/v1/admin/users/[userId]/sign-out-everywhere/route";

const contextUser = {
  id: "usr_actor",
  name: "Admin",
  role: { id: "role_admin", name: "Administrator" },
  assignedStores: [],
  permissions: ["users.manage"],
  mustChangePassword: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSessionUser.mockResolvedValue(contextUser);
});

describe("user administration API", () => {
  it("returns safe user detail by opaque ID without exposing credential fields", async () => {
    mocks.getUserDetail.mockResolvedValue({
      id: "12345678901234567890123456",
      name: "Staff",
      email: "staff@example.test",
      role: { id: "role_public", name: "Sales" },
      assignedStores: [],
      status: "active",
      mustChangePassword: true,
      version: 2,
    });
    const response = await getUser(new Request("https://app.example.test/api/v1/admin/users/12345678901234567890123456", {
      headers: { cookie: "bms_session=session" },
    }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.data.user.mustChangePassword).toBe(true);
    expect(JSON.stringify(body)).not.toContain("passwordHash");
    expect(JSON.stringify(body)).not.toContain("temporaryPassword");
    expect(mocks.getUserDetail).toHaveBeenCalledWith("12345678901234567890123456");
  });

  it("updates user profile, access, stores, and status with version and idempotency controls", async () => {
    const input = {
      version: 3,
      name: "Staff Updated",
      emailOrUsername: "STAFF@example.test",
      roleId: "01234567890123456789012345",
      assignedStoreIds: ["12345678901234567890123456"],
      primaryStoreId: "12345678901234567890123456",
      status: "inactive",
    };
    mocks.updateUser.mockResolvedValue({ data: { user: { id: "12345678901234567890123456", version: 4 } }, status: 200, replayed: false });
    const response = await patchUser(new Request("https://app.example.test/api/v1/admin/users/12345678901234567890123456", {
      method: "PATCH",
      headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "update-user-0001", cookie: "bms_session=session" },
      body: JSON.stringify(input),
    }));
    expect(response.status).toBe(200);
    expect(mocks.updateUser).toHaveBeenCalledWith("12345678901234567890123456", expect.objectContaining({
      email: "staff@example.test", status: "inactive", version: 3,
    }), "usr_actor", "update-user-0001");
  });

  it("requires idempotency before revoking all sessions", async () => {
    const response = await signOutEverywhere(new Request("https://app.example.test/api/v1/admin/users/12345678901234567890123456/sign-out-everywhere", {
      method: "POST",
      headers: { origin: "https://app.example.test", cookie: "bms_session=session" },
    }));
    expect(response.status).toBe(400);
    expect(mocks.signOutUserEverywhere).not.toHaveBeenCalled();
  });

  it("requires idempotency and same-origin write context before reaching the service", async () => {
    const response = await POST(new Request("https://app.example.test/api/v1/admin/users", {
      method: "POST",
      headers: { origin: "https://app.example.test", "content-type": "application/json", cookie: "bms_session=session" },
      body: "{}",
    }));
    expect(response.status).toBe(400);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("rejects malformed email identifiers before calling persistence", async () => {
    const response = await POST(new Request("https://app.example.test/api/v1/admin/users", {
      method: "POST",
      headers: {
        origin: "https://app.example.test",
        "content-type": "application/json",
        "idempotency-key": "create-user-0002",
        cookie: "bms_session=session",
      },
      body: JSON.stringify({
        name: "Staff",
        emailOrUsername: "not-an-email@",
        roleId: "01234567890123456789012345",
        assignedStoreIds: ["12345678901234567890123456"],
        primaryStoreId: "12345678901234567890123456",
        temporaryPassword: "a-secure-temp-password",
      }),
    }));
    expect(response.status).toBe(422);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("validates required temporary-password setup and translates an email identifier", async () => {
    const base = {
      name: "Store Staff",
      emailOrUsername: "staff@example.test",
      roleId: "01234567890123456789012345",
      assignedStoreIds: ["12345678901234567890123456"],
      primaryStoreId: "12345678901234567890123456",
      temporaryPassword: "a-secure-temp-password",
    };
    mocks.createUser.mockResolvedValue({
      user: { id: "usr_created", name: "Store Staff", mustChangePassword: true },
      status: 201,
      replayed: false,
    });

    const response = await POST(new Request("https://app.example.test/api/v1/admin/users", {
      method: "POST",
      headers: {
        origin: "https://app.example.test",
        "content-type": "application/json",
        "idempotency-key": "create-user-0001",
        cookie: "bms_session=session",
      },
      body: JSON.stringify(base),
    }));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({ data: { user: { mustChangePassword: true } } });
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({
      email: "staff@example.test",
      rolePublicId: base.roleId,
      temporaryPassword: base.temporaryPassword,
    }), "usr_actor", "create-user-0001");
  });
});
