import { describe, expect, it } from "vitest";
import { ApiHttpError } from "@/backend/shared/transport/api-handler";
import {
  requireInventoryStoreRead,
  requirePermission,
  requireStoreAccess,
} from "@/backend/shared/transport/authorization";
import type { AuthenticatedUser } from "@/backend/modules/access-control/application/auth-service";

const staff: AuthenticatedUser = {
  id: "usr_public",
  name: "Staff",
  role: { id: "role_public", name: "Sales" },
  assignedStores: [{ id: "store_assigned", name: "Dhaka", isPrimary: true }],
  permissions: ["orders.view", "inventory.view"],
  mustChangePassword: false,
};

describe("API authorization guards", () => {
  it("requires exact server-side permission keys", () => {
    expect(() => requirePermission(staff, "orders.view")).not.toThrow();
    expect(() => requirePermission(staff, "orders.cancel")).toThrowError(
      expect.objectContaining({ status: 403, code: "FORBIDDEN" }),
    );
  });

  it("limits writes and ordinary reads to assigned stores", () => {
    expect(() => requireStoreAccess(staff, "store_assigned", { mode: "write" })).not.toThrow();
    expect(() => requireStoreAccess(staff, "store_other", { mode: "write" })).toThrowError(
      expect.objectContaining({ status: 404, code: "NOT_FOUND" }),
    );
  });

  it("allows only the documented inventory read exception for other stores", () => {
    expect(() => requireInventoryStoreRead(staff, "store_other")).not.toThrow();
    expect(() => requireStoreAccess(staff, "store_other", { mode: "read" })).toThrowError(ApiHttpError);
    expect(() => requireInventoryStoreRead({ ...staff, permissions: [] }, "store_other"))
      .toThrowError(expect.objectContaining({ status: 403, code: "FORBIDDEN" }));
  });

  it("gives the fixed Administrator role cross-store scope without skipping permission checks", () => {
    const administrator: AuthenticatedUser = {
      ...staff,
      role: { ...staff.role, name: "Administrator" },
      assignedStores: [],
    };
    expect(() => requireStoreAccess(administrator, "any_store", { mode: "write" })).not.toThrow();
    expect(() => requirePermission(administrator, "orders.cancel")).toThrowError(
      expect.objectContaining({ status: 403 }),
    );
  });
});
