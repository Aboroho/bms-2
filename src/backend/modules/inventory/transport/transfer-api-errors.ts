import { ApiHttpError } from "@/backend/shared/transport/api-handler";
import { TransferCommandError } from "@/backend/modules/inventory/application/transfer-service";
const map: Record<string, { status: number; code: string; message: string }> = {
  ACTOR_NOT_FOUND: { status: 401, code: "UNAUTHENTICATED", message: "Sign in to continue." },
  TRANSFER_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "The transfer was not found." },
  STORE_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "The store was not found." },
  VARIANT_NOT_FOUND: { status: 422, code: "INVALID_VARIANT", message: "One or more active variants could not be found." },
  SAME_STORE: { status: 422, code: "INVALID_STORES", message: "Source and destination stores must be different." },
  INVALID_LINES: { status: 422, code: "VALIDATION_ERROR", message: "Enter at least one valid, unique transfer line." },
  INVALID_NOTE: { status: 422, code: "VALIDATION_ERROR", message: "The note is too long." },
  VERSION_CONFLICT: { status: 409, code: "VERSION_CONFLICT", message: "The transfer changed. Reload and try again." },
  INVALID_STATUS: { status: 409, code: "INVALID_STATUS", message: "This action is not available for the transfer's current status." },
  INSUFFICIENT_AVAILABLE_STOCK: { status: 409, code: "INSUFFICIENT_AVAILABLE_STOCK", message: "One or more transfer lines exceed available stock." },
  CONCURRENT_UPDATE: { status: 409, code: "CONCURRENT_UPDATE", message: "Stock changed while processing. Reload and try again." },
  TRANSIT_BALANCE_MISMATCH: { status: 409, code: "TRANSIT_BALANCE_MISMATCH", message: "The in-transit balance does not match the transfer quantity." },
  INVALID_RECEIVED_AT: { status: 422, code: "VALIDATION_ERROR", message: "Enter a valid received date." },
  IDEMPOTENCY_KEY_REUSED: { status: 409, code: "IDEMPOTENCY_KEY_REUSED", message: "This idempotency key was already used for another request." },
};
export function transferApiError(error: TransferCommandError) { const entry = map[error.reason] ?? { status: 409, code: "TRANSFER_CONFLICT", message: "The transfer operation could not be completed." }; return new ApiHttpError(entry.status, entry.code, entry.message, undefined, error.details); }
