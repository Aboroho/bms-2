import { ProductCommandError, getVariant } from "@/backend/modules/catalog/application/product-service";
import { productApiError } from "@/backend/modules/catalog/transport/product-api-errors";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const runtime = "nodejs";
function variantId(request: Request) { const id = new URL(request.url).pathname.split("/").at(-1) ?? ""; try { return decodeURIComponent(id); } catch { throw new ApiHttpError(404, "NOT_FOUND", "The variant was not found."); } }
export const GET = withPermissionApi("products.view", async (request, context) => {
  const id = variantId(request); if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The variant was not found.");
  try {
    const result = await getVariant(id); const canViewCosts = context.user.permissions.includes("costs.view");
    if (!canViewCosts) { const variant = { ...result.data } as Record<string, unknown>; delete variant.purchaseCostOverride; delete variant.averageCost; return apiSuccessResponse({ variant }, context.requestId); }
    return apiSuccessResponse({ variant: result.data }, context.requestId);
  } catch (error) { if (error instanceof ProductCommandError) throw productApiError(error); throw error; }
});
