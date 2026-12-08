import { z } from "zod";
import { ProductCommandError, getVariant, updateVariant } from "@/backend/modules/catalog/application/product-service";
import { productApiError } from "@/backend/modules/catalog/transport/product-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const publicId = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/i);
const money = z.union([z.string().trim().min(1).max(32), z.number().finite()]).nullable();
const patchSchema = z.object({ version: z.number().int().min(1), sku: z.string().trim().min(1).max(100).optional(), purchaseCostOverride: money.optional(), sellingPriceOverride: money.optional(), discountPriceOverride: money.optional(), lowStockThreshold: z.number().int().min(0).max(4294967295).nullable().optional(), status: z.enum(["active", "inactive", "archived"]).optional(), imageUploadId: publicId.nullable().optional(), imageUrl: z.string().url().max(2048).nullable().optional() }).strict().refine((value) => Object.keys(value).some((key) => key !== "version"), "Provide at least one variant field to update.");
function variantId(request: Request) { const id = new URL(request.url).pathname.split("/").at(-1) ?? ""; try { return decodeURIComponent(id); } catch { throw new ApiHttpError(404, "NOT_FOUND", "The variant was not found."); } }
export const GET = withPermissionApi("products.view", async (request, context) => {
  const id = variantId(request); if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The variant was not found.");
  try {
    const result = await getVariant(id); const canViewCosts = context.user.permissions.includes("costs.view");
    if (!canViewCosts) { const variant = { ...result.data } as Record<string, unknown>; delete variant.purchaseCostOverride; delete variant.averageCost; return apiSuccessResponse({ variant }, context.requestId); }
    return apiSuccessResponse({ variant: result.data }, context.requestId);
  } catch (error) { if (error instanceof ProductCommandError) throw productApiError(error); throw error; }
});
export const PATCH = withPermissionApi("products.edit", async (request, context) => {
  assertSameOrigin(request);
  const id = variantId(request); if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The variant was not found.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 16_384)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = patchSchema.safeParse(body); if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter valid variant fields.", Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join(".") || "body", issue.message])));
  if (!context.user.permissions.includes("costs.view") && (parsed.data.purchaseCostOverride !== undefined)) throw new ApiHttpError(403, "FORBIDDEN", "Purchase Cost requires the costs.view permission.");
  try { const result = await updateVariant(id, parsed.data, context.user.id, key); return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status); }
  catch (error) { if (error instanceof ProductCommandError) throw productApiError(error); throw error; }
});
