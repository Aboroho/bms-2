import { BrandCommandError } from "@/backend/modules/catalog/application/brand-service";
import { ApiHttpError } from "@/backend/shared/transport/api-handler";

export function brandApiError(error: BrandCommandError): ApiHttpError {
  if (error.reason === "BRAND_NOT_FOUND") return new ApiHttpError(404, "NOT_FOUND", "The brand was not found.");
  if (error.reason === "ACTOR_UNAVAILABLE") return new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
  if (error.reason === "IDEMPOTENCY_REUSED") return new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
  if (error.reason === "NAME_CONFLICT") return new ApiHttpError(409, "BRAND_NAME_CONFLICT", "A brand with this name or generated URL key already exists.");
  if (error.reason === "BRAND_IN_USE") return new ApiHttpError(409, "BRAND_IN_USE", "Brands assigned to products cannot be deleted. Deactivate the brand instead.");
  if (error.reason === "VERSION_CONFLICT") return new ApiHttpError(409, "VERSION_CONFLICT", "This brand changed. Reload before saving.");
  return new ApiHttpError(409, "CONCURRENT_REQUEST", "The brand could not be saved due to a concurrent request.");
}
