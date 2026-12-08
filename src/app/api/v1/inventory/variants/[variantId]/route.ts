import { InventoryCommandError, getVariantStock } from "@/backend/modules/inventory/application/inventory-service";
import { inventoryApiError } from "@/backend/modules/inventory/transport/inventory-api-errors";
import { requireInventoryStoreRead } from "@/backend/shared/transport/authorization";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const runtime = "nodejs";
export const GET = withPermissionApi("inventory.view", async (request, context) => {
  const variantId = new URL(request.url).pathname.split("/").at(-1) ?? "";
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(variantId)) throw new ApiHttpError(404, "NOT_FOUND", "The variant was not found.");
  const storeId = new URL(request.url).searchParams.get("storeId") ?? undefined;
  if (storeId) { if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(storeId)) throw new ApiHttpError(400, "INVALID_QUERY", "The store filter is invalid."); requireInventoryStoreRead(context.user, storeId); }
  try { const stock = await getVariantStock(variantId, storeId); for (const row of stock) requireInventoryStoreRead(context.user, row.storeId); return apiSuccessResponse(stock, context.requestId); }
  catch (error) { if (error instanceof InventoryCommandError) throw inventoryApiError(error); throw error; }
});
