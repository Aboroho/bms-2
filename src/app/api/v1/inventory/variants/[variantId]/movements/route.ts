import { z } from "zod";
import { InventoryCommandError, listVariantMovements } from "@/backend/modules/inventory/application/inventory-service";
import { inventoryApiError } from "@/backend/modules/inventory/transport/inventory-api-errors";
import { requireInventoryStoreRead } from "@/backend/shared/transport/authorization";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const runtime = "nodejs";
export const GET = withPermissionApi("inventory.view", async (request, context) => {
  const url = new URL(request.url), variantId = url.pathname.split("/").at(-2) ?? "";
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(variantId)) throw new ApiHttpError(404, "NOT_FOUND", "The variant was not found.");
  const page = Number(url.searchParams.get("page") ?? "1"), perPage = Number(url.searchParams.get("perPage") ?? "25");
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(perPage) || perPage < 1 || perPage > 100) throw new ApiHttpError(400, "INVALID_QUERY", "Page and perPage must be valid.");
  const storeId = url.searchParams.get("storeId") ?? undefined; if (storeId) { if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(storeId)) throw new ApiHttpError(400, "INVALID_QUERY", "The store filter is invalid."); requireInventoryStoreRead(context.user, storeId); }
  const bucketRaw = url.searchParams.get("bucket"), bucket = bucketRaw ? z.enum(["on_hand", "reserved", "pending_inspection", "damaged", "in_transit"]).safeParse(bucketRaw) : null;
  if (bucket && !bucket.success) throw new ApiHttpError(400, "INVALID_QUERY", "The bucket filter is invalid.");
  const fromRaw = url.searchParams.get("from"), toRaw = url.searchParams.get("to"), from = fromRaw ? new Date(fromRaw) : undefined, to = toRaw ? new Date(toRaw) : undefined;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) throw new ApiHttpError(400, "INVALID_QUERY", "The date range is invalid.");
  const type = url.searchParams.get("type"); if (type && !/^[a-z_]{1,40}$/.test(type)) throw new ApiHttpError(400, "INVALID_QUERY", "The movement type is invalid.");
  try { const result = await listVariantMovements(variantId, { storeId, bucket: bucket?.success ? bucket.data : undefined, type: type ?? undefined, from, to, page, perPage }); for (const store of new Set(result.data.map((row) => row.storeId))) requireInventoryStoreRead(context.user, store); return apiSuccessResponse(result.data, context.requestId, result.meta); }
  catch (error) { if (error instanceof InventoryCommandError) throw inventoryApiError(error); throw error; }
});
