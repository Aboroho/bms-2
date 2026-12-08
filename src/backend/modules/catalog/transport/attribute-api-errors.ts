import { AttributeCommandError } from "@/backend/modules/catalog/application/attribute-service";
import { ApiHttpError } from "@/backend/shared/transport/api-handler";

export function attributeApiError(error: AttributeCommandError): ApiHttpError {
  if (error.reason === "ATTRIBUTE_NOT_FOUND" || error.reason === "VALUE_NOT_FOUND") return new ApiHttpError(404, "NOT_FOUND", "The attribute or value was not found.");
  if (error.reason === "ACTOR_UNAVAILABLE") return new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
  if (error.reason === "IDEMPOTENCY_REUSED") return new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
  if (error.reason === "VERSION_CONFLICT") return new ApiHttpError(409, "VERSION_CONFLICT", "This attribute or value changed. Reload before saving.");
  if (error.reason === "CODE_CONFLICT") return new ApiHttpError(409, "ATTRIBUTE_CODE_CONFLICT", "An attribute with a conflicting code already exists.");
  if (error.reason === "VALUE_CONFLICT") return new ApiHttpError(409, "ATTRIBUTE_VALUE_CONFLICT", "This value or SKU code is already used by the attribute.");
  if (error.reason === "SKU_CODE_CONFLICT") return new ApiHttpError(409, "SKU_CODE_CONFLICT", "This SKU code is already used by the attribute.");
  if (error.reason === "COLOR_ATTRIBUTE_ONLY") return new ApiHttpError(422, "COLOR_ATTRIBUTE_ONLY", "Colour swatches are only supported on the Color attribute.");
  if (error.reason === "ATTRIBUTE_IN_USE") return new ApiHttpError(409, "ATTRIBUTE_IN_USE", "An attribute used by product variants cannot be deleted.");
  if (error.reason === "VALUE_IN_USE") return new ApiHttpError(409, "ATTRIBUTE_VALUE_IN_USE", "A value used by product variants cannot be deleted; deactivate it instead.");
  return new ApiHttpError(409, "CONCURRENT_REQUEST", "The catalog setting could not be saved due to a concurrent request.");
}
