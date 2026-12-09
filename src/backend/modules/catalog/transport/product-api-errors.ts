import { ApiHttpError } from "@/backend/shared/transport/api-handler";
import { ProductCommandError } from "@/backend/modules/catalog/application/product-service";

const messages: Record<string, { status: number; code: string; message: string }> = {
  ACTOR_NOT_FOUND: { status: 401, code: "UNAUTHENTICATED", message: "Sign in to continue." },
  PRODUCT_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "The product was not found." },
  VARIANT_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "The variant was not found." },
  VERSION_CONFLICT: { status: 409, code: "VERSION_CONFLICT", message: "The variant changed. Reload it and try again." },
  INVALID_SKU: { status: 422, code: "VALIDATION_ERROR", message: "Enter a valid variant SKU." },
  DUPLICATE_SKU: { status: 409, code: "DUPLICATE_SKU", message: "This SKU is already in use." },
  PRODUCT_IN_USE: { status: 409, code: "PRODUCT_IN_USE", message: "This product has stock or transaction history and cannot be deleted." },
  PRODUCT_ARCHIVED: { status: 409, code: "PRODUCT_ARCHIVED", message: "Restore an archived product before changing its status." },
  PRODUCT_NOT_ARCHIVED: { status: 409, code: "PRODUCT_NOT_ARCHIVED", message: "Only archived products can be restored." },
  CATEGORY_NOT_FOUND: { status: 422, code: "INVALID_CATEGORY", message: "Choose an active category." },
  BRAND_NOT_FOUND: { status: 422, code: "INVALID_BRAND", message: "Choose an active brand." },
  ATTRIBUTE_VALUE_NOT_FOUND: { status: 422, code: "INVALID_ATTRIBUTE_VALUE", message: "Choose active attributes and values." },
  MEDIA_NOT_FOUND: { status: 422, code: "INVALID_MEDIA", message: "Choose an uploaded image." },
  INVALID_REFERENCE: { status: 422, code: "INVALID_REFERENCE", message: "One or more references are invalid." },
  DUPLICATE_PRODUCT_FIELD: { status: 409, code: "DUPLICATE_PRODUCT_FIELD", message: "The product slug or SKU is already in use." },
  INVALID_PRODUCT: { status: 422, code: "VALIDATION_ERROR", message: "Enter valid product details." },
  INVALID_TITLE: { status: 422, code: "VALIDATION_ERROR", message: "Enter a valid product title." },
  INVALID_ATTRIBUTES: { status: 422, code: "VALIDATION_ERROR", message: "Select valid product attributes." },
  DUPLICATE_ATTRIBUTE: { status: 422, code: "VALIDATION_ERROR", message: "An attribute can only be selected once." },
  INVALID_VARIANTS: { status: 422, code: "VALIDATION_ERROR", message: "Every variant must have a unique combination and SKU." },
  INVALID_VARIANT_COUNT: { status: 422, code: "VALIDATION_ERROR", message: "Provide one variant for every active attribute combination." },
  INVALID_VARIANT_PROPOSAL: { status: 422, code: "INVALID_VARIANT_PROPOSAL", message: "The variant proposal is incomplete or invalid. Preview the changes again." },
  KEPT_VARIANT_SKU_CHANGED: { status: 422, code: "KEPT_VARIANT_SKU_CHANGED", message: "Existing variant SKUs cannot be changed through variant-set updates." },
  VARIANT_CHANGE_BASE_SKU_CONFLICT: { status: 422, code: "VARIANT_CHANGE_BASE_SKU_CONFLICT", message: "Change the base SKU separately from the variant set." },
  TOO_MANY_VARIANTS: { status: 422, code: "VALIDATION_ERROR", message: "A product cannot have more than 500 variants." },
  ACTIVE_VARIANT_REQUIRED: { status: 422, code: "VALIDATION_ERROR", message: "At least one variant must be active." },
  INVALID_DISCOUNT_PRICE: { status: 422, code: "VALIDATION_ERROR", message: "Discount price must be lower than the effective selling price." },
  INVALID_SELLING_PRICE: { status: 422, code: "VALIDATION_ERROR", message: "Enter a valid non-negative selling price." },
  INVALID_PURCHASE_COST: { status: 422, code: "VALIDATION_ERROR", message: "Enter a valid non-negative purchase cost." },
  INVALID_SELLING_PRICE_OVERRIDE: { status: 422, code: "VALIDATION_ERROR", message: "Enter a valid variant selling price." },
  INVALID_PURCHASE_COST_OVERRIDE: { status: 422, code: "VALIDATION_ERROR", message: "Enter a valid variant purchase cost." },
  INVALID_DISCOUNT_PRICE_OVERRIDE: { status: 422, code: "VALIDATION_ERROR", message: "Enter a valid variant discount price." },
  IDEMPOTENCY_KEY_REUSED: { status: 409, code: "IDEMPOTENCY_KEY_REUSED", message: "This idempotency key was already used for another request." },
};

export function productApiError(error: ProductCommandError): ApiHttpError {
  const mapped = messages[error.reason] ?? { status: 409, code: "CONCURRENT_REQUEST", message: "The product changed while processing your request." };
  return new ApiHttpError(mapped.status, mapped.code, mapped.message);
}
