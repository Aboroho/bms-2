import type { AuthenticatedUser } from "@/backend/modules/access-control/application/auth-service";
import { ApiHttpError } from "./api-handler";

export function requirePermission(user: AuthenticatedUser, permission: string): void {
  if (!user.permissions.includes(permission)) {
    throw new ApiHttpError(403, "FORBIDDEN", "You do not have permission to perform this action.");
  }
}

/** Store IDs in requests are always public/opaque IDs, never internal database keys. */
export function requireStoreAccess(
  user: AuthenticatedUser,
  storePublicId: string,
  options: { mode: "read" | "write"; allowOtherStoreRead?: boolean } = { mode: "write" },
): void {
  if (user.role.name === "Administrator") return;
  if (user.assignedStores.some((store) => store.id === storePublicId)) return;
  if (options.mode === "read" && options.allowOtherStoreRead) return;

  // Match the API contract's non-disclosure rule for records outside a user's scope.
  throw new ApiHttpError(404, "NOT_FOUND", "The requested resource was not found.");
}

/** Only inventory reads may opt into the documented cross-store, read-only staff view. */
export function requireInventoryStoreRead(user: AuthenticatedUser, storePublicId: string): void {
  requirePermission(user, "inventory.view");
  requireStoreAccess(user, storePublicId, { mode: "read", allowOtherStoreRead: true });
}
