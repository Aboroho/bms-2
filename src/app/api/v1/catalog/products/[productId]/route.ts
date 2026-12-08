import { ProductCommandError, deleteProduct, getProduct } from "@/backend/modules/catalog/application/product-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { productApiError } from "@/backend/modules/catalog/transport/product-api-errors";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";

export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
function productId(request: Request) { const id = new URL(request.url).pathname.split("/").at(-1) ?? ""; try { return decodeURIComponent(id); } catch { throw new ApiHttpError(404, "NOT_FOUND", "The product was not found."); } }
export const GET = withPermissionApi("products.view", async (request, context) => {
  const id = productId(request); if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The product was not found.");
  try {
    const result = await getProduct(id); const canViewCosts = context.user.permissions.includes("costs.view");
    if (!canViewCosts) { const product = { ...result.data } as Record<string, unknown>; delete product.purchaseCost; const variants = (product.variants as Array<Record<string, unknown>>).map((source) => { const variant = { ...source }; delete variant.purchaseCostOverride; delete variant.averageCost; return variant; }); return apiSuccessResponse({ product: { ...product, variants } }, context.requestId); }
    return apiSuccessResponse({ product: result.data }, context.requestId);
  } catch (error) { if (error instanceof ProductCommandError) throw productApiError(error); throw error; }
});

export const DELETE = withPermissionApi("products.delete", async (request, context) => {
  assertSameOrigin(request);
  const id = productId(request); if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The product was not found.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  const versionRaw = new URL(request.url).searchParams.get("version"); const version = Number(versionRaw);
  if (!Number.isInteger(version) || version < 1) throw new ApiHttpError(400, "INVALID_VERSION", "Send the current product version in the version query parameter.");
  try { const result = await deleteProduct(id, { version }, context.user.id, key); return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status); }
  catch (error) { if (error instanceof ProductCommandError) throw productApiError(error); throw error; }
});
