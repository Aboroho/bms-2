import { StoreAdminError } from "@/backend/modules/settings/application/store-admin-service";
import { ApiHttpError } from "@/backend/shared/transport/api-handler";

export function throwStoreAdminApiError(error: StoreAdminError): never {
  if (error.reason === "STORE_NOT_FOUND") throw new ApiHttpError(404, "NOT_FOUND", "The store was not found.");
  if (error.reason === "VERSION_CONFLICT") throw new ApiHttpError(409, "VERSION_CONFLICT", "This store changed. Reload before saving.");
  if (error.reason === "IDEMPOTENCY_REUSED") throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
  if (error.reason === "DUPLICATE_CODE") throw new ApiHttpError(409, "STORE_CODE_ALREADY_EXISTS", "Choose a unique store code.");
  if (error.reason === "LAST_ACTIVE_STORE") throw new ApiHttpError(409, "ACTIVE_STORE_REQUIRED", "At least one store must remain active.");
  if (error.reason === "ACTOR_UNAVAILABLE") throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
  throw new ApiHttpError(409, "CONCURRENT_REQUEST", "The store could not be updated due to a concurrent change.");
}
