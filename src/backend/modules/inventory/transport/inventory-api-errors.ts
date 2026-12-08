import { ApiHttpError } from "@/backend/shared/transport/api-handler";
import { InventoryCommandError } from "@/backend/modules/inventory/application/inventory-service";
const map: Record<string, { status: number; code: string; message: string }> = {
  ACTOR_NOT_FOUND: { status: 401, code: "UNAUTHENTICATED", message: "Sign in to continue." },
  STORE_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "The store was not found." },
  VARIANT_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "The variant was not found." },
  ADJUSTMENT_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "The adjustment was not found." },
  INVALID_QUANTITY: { status: 422, code: "VALIDATION_ERROR", message: "Quantity must be a positive whole number." },
  INVALID_REASON: { status: 422, code: "VALIDATION_ERROR", message: "A valid adjustment reason is required." },
  INVALID_NOTE: { status: 422, code: "VALIDATION_ERROR", message: "The note is too long." },
  INVALID_DAMAGED_ADJUSTMENT: { status: 422, code: "INVALID_DAMAGED_ADJUSTMENT", message: "Damaged stock can only be reduced using a write-off." },
  OVERRIDE_REASON_REQUIRED: { status: 422, code: "OVERRIDE_REASON_REQUIRED", message: "An override reason is required." },
  INVALID_OVERRIDE: { status: 422, code: "INVALID_OVERRIDE", message: "An override is only available for on-hand adjustments." },
  NEGATIVE_AVAILABLE: { status: 409, code: "NEGATIVE_AVAILABLE", message: "The adjustment would make available stock negative." },
  IDEMPOTENCY_KEY_REUSED: { status: 409, code: "IDEMPOTENCY_KEY_REUSED", message: "This idempotency key was already used for another request." },
  CONCURRENT_UPDATE: { status: 409, code: "CONCURRENT_UPDATE", message: "Stock changed while processing. Reload and try again." },
  CONCURRENT_REQUEST: { status: 409, code: "CONCURRENT_REQUEST", message: "A concurrent inventory request was detected." },
};
export function inventoryApiError(error: InventoryCommandError) { const entry = map[error.reason] ?? { status: 409, code: "INVENTORY_CONFLICT", message: "The inventory operation could not be completed." }; return new ApiHttpError(entry.status, entry.code, entry.message); }
