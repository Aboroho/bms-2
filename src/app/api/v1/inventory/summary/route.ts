import { inventorySummary, listActiveInventoryStores } from "@/backend/modules/inventory/application/inventory-service";
import { requireInventoryStoreRead } from "@/backend/shared/transport/authorization";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const runtime = "nodejs";
const publicId = /^[0-9A-HJKMNP-TV-Z]{26}$/i;
export const GET = withPermissionApi("inventory.view", async (request, context) => {
  const url = new URL(request.url), storeId = url.searchParams.get("storeId") ?? undefined;
  if (storeId) { if (!publicId.test(storeId)) throw new ApiHttpError(400, "INVALID_QUERY", "The store filter is invalid."); requireInventoryStoreRead(context.user, storeId); }
  const scope = url.searchParams.get("storeScope"); if (scope && !["all", "assigned"].includes(scope)) throw new ApiHttpError(400, "INVALID_QUERY", "The store scope is invalid.");
  let storeIds: string[] | undefined;
  if (!storeId && context.user.role.name !== "Administrator") {
    if (scope === "all") { storeIds = await listActiveInventoryStores(); for (const id of storeIds) requireInventoryStoreRead(context.user, id); }
    else storeIds = context.user.assignedStores.map((store) => store.id);
  }
  return apiSuccessResponse(await inventorySummary({ storeId, storeIds, includeCosts: context.user.permissions.includes("costs.view") }), context.requestId);
});
