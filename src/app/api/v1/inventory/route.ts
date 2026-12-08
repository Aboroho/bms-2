import { listActiveInventoryStores, listInventory } from "@/backend/modules/inventory/application/inventory-service";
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
  const page = Number(url.searchParams.get("page") ?? "1"), perPage = Number(url.searchParams.get("perPage") ?? "25");
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(perPage) || perPage < 1 || perPage > 100) throw new ApiHttpError(400, "INVALID_QUERY", "Page and perPage must be valid.");
  const search = url.searchParams.get("search") ?? undefined, categoryId = url.searchParams.get("categoryId") ?? undefined, brandId = url.searchParams.get("brandId") ?? undefined;
  if ((search && search.length > 100) || (categoryId && !publicId.test(categoryId)) || (brandId && !publicId.test(brandId))) throw new ApiHttpError(400, "INVALID_QUERY", "One or more filters are invalid.");
  const stockStatus = url.searchParams.get("stockStatus")?.split(",").filter(Boolean);
  const allowedStatuses = ["low", "out_of_stock", "negative", "normal"];
  if (stockStatus?.some((status) => !allowedStatuses.includes(status))) throw new ApiHttpError(400, "INVALID_QUERY", "The stock status filter is invalid.");
  const result = await listInventory({ storeId, storeIds, search, categoryId, brandId, stockStatus, page, perPage, includeCosts: context.user.permissions.includes("costs.view") });
  return apiSuccessResponse(result.data, context.requestId, result.meta);
});
