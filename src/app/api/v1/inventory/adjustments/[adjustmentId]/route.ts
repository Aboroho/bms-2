import { getAdjustment, InventoryCommandError } from "@/backend/modules/inventory/application/inventory-service";
import { inventoryApiError } from "@/backend/modules/inventory/transport/inventory-api-errors";
import { requireInventoryStoreRead } from "@/backend/shared/transport/authorization";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const runtime = "nodejs";
export const GET = withPermissionApi("inventory.view", async (request, context) => {
  const id = new URL(request.url).pathname.split("/").at(-1) ?? "";
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The adjustment was not found.");
  try { const adjustment = await getAdjustment(id); requireInventoryStoreRead(context.user, adjustment.store.publicId); return apiSuccessResponse(adjustment, context.requestId); }
  catch (error) { if (error instanceof InventoryCommandError) throw inventoryApiError(error); throw error; }
});
