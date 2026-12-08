import { ApiHttpError } from "@/backend/shared/transport/api-handler";
import { SupplierCommandError } from "@/backend/modules/purchasing/application/supplier-service";
const map: Record<string, { status: number; code: string; message: string }> = {
  ACTOR_NOT_FOUND: { status: 401, code: "UNAUTHENTICATED", message: "Sign in to continue." },
  SUPPLIER_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "The supplier was not found." },
  SUPPLIER_IN_USE: { status: 409, code: "SUPPLIER_IN_USE", message: "A supplier with purchase history cannot be deleted." },
  SUPPLIER_ARCHIVED: { status: 409, code: "SUPPLIER_ARCHIVED", message: "Archived suppliers cannot be edited." },
  NAME_CONFLICT: { status: 409, code: "NAME_CONFLICT", message: "A supplier with this name already exists." },
  INVALID_SUPPLIER: { status: 422, code: "VALIDATION_ERROR", message: "Enter a valid supplier name." },
  VERSION_CONFLICT: { status: 409, code: "VERSION_CONFLICT", message: "The supplier changed. Reload and try again." },
  IDEMPOTENCY_KEY_REUSED: { status: 409, code: "IDEMPOTENCY_KEY_REUSED", message: "This idempotency key was already used for another request." },
};
export function supplierApiError(error: SupplierCommandError) { const entry = map[error.reason] ?? { status: 409, code: "SUPPLIER_CONFLICT", message: "The supplier operation could not be completed." }; return new ApiHttpError(entry.status, entry.code, entry.message); }
