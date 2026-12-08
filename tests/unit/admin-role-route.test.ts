import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  createRole: vi.fn(),
  updateRole: vi.fn(),
  duplicateRole: vi.fn(),
  deleteRole: vi.fn(),
  getRoleDetail: vi.fn(),
  listRoles: vi.fn(),
  RoleCommandError: class RoleCommandError extends Error {
    constructor(readonly reason: string) { super(reason); }
  },
}));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/access-control/application/role-command-service", () => ({
  createRole: mocks.createRole,
  updateRole: mocks.updateRole,
  duplicateRole: mocks.duplicateRole,
  deleteRole: mocks.deleteRole,
  RoleCommandError: mocks.RoleCommandError,
}));
vi.mock("@/backend/modules/access-control/application/role-query-service", () => ({
  getRoleDetail: mocks.getRoleDetail,
  listRoles: mocks.listRoles,
}));

import { POST } from "@/app/api/v1/admin/roles/route";
import { GET, PATCH, DELETE } from "@/app/api/v1/admin/roles/[roleId]/route";
import { POST as duplicate } from "@/app/api/v1/admin/roles/[roleId]/duplicate/route";

const actor = {
  id: "usr_admin",
  name: "Administrator",
  role: { id: "role_admin", name: "Administrator" },
  assignedStores: [],
  permissions: ["roles.manage"],
  mustChangePassword: false,
};
const roleId = "01234567890123456789012345";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSessionUser.mockResolvedValue(actor);
});

describe("role administration routes", () => {
  it("creates custom roles with idempotency and exact permission keys", async () => {
    mocks.createRole.mockResolvedValue({
      role: { id: roleId, name: "Sales", description: null, isSystem: false, userCount: 0, permissionCodes: ["orders.view"], version: 1 },
      status: 201,
      replayed: false,
    });
    const response = await POST(new Request("https://app.example.test/api/v1/admin/roles", {
      method: "POST",
      headers: {
        origin: "https://app.example.test",
        "content-type": "application/json",
        "idempotency-key": "create-role-0001",
        cookie: "bms_session=session",
      },
      body: JSON.stringify({ name: "Sales", permissionCodes: ["orders.view"] }),
    }));
    expect(response.status).toBe(201);
    expect(mocks.createRole).toHaveBeenCalledWith({ name: "Sales", permissionCodes: ["orders.view"] }, "usr_admin", "create-role-0001");
  });

  it("gets role detail using opaque route IDs and applies versioned updates", async () => {
    mocks.getRoleDetail.mockResolvedValue({ id: roleId, name: "Sales", permissionCodes: ["orders.view"] });
    const getResponse = await GET(new Request(`https://app.example.test/api/v1/admin/roles/${roleId}`, {
      headers: { cookie: "bms_session=session" },
    }));
    expect(getResponse.status).toBe(200);
    expect(mocks.getRoleDetail).toHaveBeenCalledWith(roleId);

    mocks.updateRole.mockResolvedValue({ role: { id: roleId, name: "Sales Lead" }, status: 200, replayed: false });
    const patchResponse = await PATCH(new Request(`https://app.example.test/api/v1/admin/roles/${roleId}`, {
      method: "PATCH",
      headers: {
        origin: "https://app.example.test",
        "content-type": "application/json",
        "idempotency-key": "update-role-0001",
        cookie: "bms_session=session",
      },
      body: JSON.stringify({ version: 2, name: "Sales Lead", permissionCodes: ["orders.view"] }),
    }));
    expect(patchResponse.status).toBe(200);
    expect(mocks.updateRole).toHaveBeenCalledWith(
      roleId,
      { version: 2, name: "Sales Lead", permissionCodes: ["orders.view"] },
      "usr_admin",
      "update-role-0001",
    );
  });

  it("duplicates roles and requires an idempotency key before deleting them", async () => {
    mocks.duplicateRole.mockResolvedValue({ role: { id: "new-role" }, status: 201, replayed: false });
    const duplicateResponse = await duplicate(new Request(`https://app.example.test/api/v1/admin/roles/${roleId}/duplicate`, {
      method: "POST",
      headers: {
        origin: "https://app.example.test",
        "content-type": "application/json",
        "idempotency-key": "duplicate-role-001",
        cookie: "bms_session=session",
      },
      body: JSON.stringify({ name: "Sales Copy" }),
    }));
    expect(duplicateResponse.status).toBe(201);
    expect(mocks.duplicateRole).toHaveBeenCalledWith(roleId, "Sales Copy", "usr_admin", "duplicate-role-001");

    const missingKey = await DELETE(new Request(`https://app.example.test/api/v1/admin/roles/${roleId}`, {
      method: "DELETE",
      headers: { origin: "https://app.example.test", cookie: "bms_session=session" },
    }));
    expect(missingKey.status).toBe(400);
    expect(mocks.deleteRole).not.toHaveBeenCalled();
  });
});
