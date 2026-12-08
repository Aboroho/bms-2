import { z } from "zod";
import { createAdjustment, listAdjustments, InventoryCommandError } from "@/backend/modules/inventory/application/inventory-service";
import { inventoryApiError } from "@/backend/modules/inventory/transport/inventory-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi, requireStoreAccess } from "@/backend/shared/transport/authenticated-api";
import { requireInventoryStoreRead } from "@/backend/shared/transport/authorization";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const publicId = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/i);
const schema = z.object({ storeId: publicId, variantId: publicId, bucket: z.enum(["on_hand", "damaged"]), direction: z.enum(["increase", "decrease"]), quantity: z.number().int().min(1).max(2147483647), reason: z.string().trim().min(1).max(60), note: z.string().trim().max(500).nullable().optional(), override: z.object({ enabled: z.boolean(), reason: z.string().trim().max(500).nullable().optional() }).strict().optional() }).strict();
export const GET = withPermissionApi("inventory.view", async (request, context) => {
  const url = new URL(request.url), page = Number(url.searchParams.get("page") ?? "1"), perPage = Number(url.searchParams.get("perPage") ?? "25"), storeId = url.searchParams.get("storeId") ?? undefined;
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(perPage) || perPage < 1 || perPage > 100) throw new ApiHttpError(400, "INVALID_QUERY", "Page and perPage must be valid.");
  if (storeId) { if (!publicId.safeParse(storeId).success) throw new ApiHttpError(400, "INVALID_QUERY", "The store filter is invalid."); requireInventoryStoreRead(context.user, storeId); }
  const storeIds = context.user.role.name === "Administrator" || storeId ? undefined : context.user.assignedStores.map((store) => store.id);
  const result = await listAdjustments({ storeId, storeIds, page, perPage });
  return apiSuccessResponse(result.data, context.requestId, result.meta);
});

export const POST = withPermissionApi("inventory.adjust", async (request, context) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 16_384)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = schema.safeParse(body); if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter valid inventory adjustment details.", Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join(".") || "body", issue.message])));
  requireStoreAccess(context.user, parsed.data.storeId, { mode: "write" });
  if (parsed.data.override?.enabled && !(context.user.role.name === "Administrator" && context.user.permissions.includes("inventory.override"))) throw new ApiHttpError(403, "FORBIDDEN", "Only an authorized Administrator can override negative available stock.");
  try { const result = await createAdjustment(parsed.data, context.user.id, key); return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status); }
  catch (error) { if (error instanceof InventoryCommandError) throw inventoryApiError(error); throw error; }
});
