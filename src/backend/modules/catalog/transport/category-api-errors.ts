import { CategoryCommandError } from "@/backend/modules/catalog/application/category-service";
import { ApiHttpError } from "@/backend/shared/transport/api-handler";

export function categoryApiError(error: CategoryCommandError): ApiHttpError {
  if (error.reason === "CATEGORY_NOT_FOUND" || error.reason === "PARENT_NOT_FOUND") return new ApiHttpError(404, "NOT_FOUND", "The category or its parent was not found.");
  if (error.reason === "ACTOR_UNAVAILABLE") return new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
  if (error.reason === "IDEMPOTENCY_REUSED") return new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
  if (error.reason === "VERSION_CONFLICT") return new ApiHttpError(409, "VERSION_CONFLICT", "This category changed. Reload before saving.");
  if (error.reason === "CATEGORY_CYCLE") return new ApiHttpError(422, "CATEGORY_CYCLE", "A category cannot be placed beneath itself or one of its descendants.");
  if (error.reason === "SLUG_CONFLICT") return new ApiHttpError(409, "CATEGORY_NAME_CONFLICT", "A category with a conflicting generated URL key already exists.");
  if (error.reason === "CATEGORY_IN_USE") return new ApiHttpError(409, "CATEGORY_IN_USE", "Categories with products or child categories cannot be deleted.");
  return new ApiHttpError(409, "CONCURRENT_REQUEST", "The category could not be saved due to a concurrent request.");
}
