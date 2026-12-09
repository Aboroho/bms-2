import { ProductCommandError, deleteProduct, getProduct } from "@/backend/modules/catalog/application/product-service";
import { patchProduct } from "@/backend/modules/catalog/application/product-update-service";
import { z } from "zod";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { productApiError } from "@/backend/modules/catalog/transport/product-api-errors";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";

export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const publicId = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/i);
const money = z.union([z.string().trim().min(1).max(32), z.number().finite()]).nullable();
const patchSchema = z.object({ version: z.number().int().min(1), title: z.string().trim().min(1).max(180).optional(), slug: z.string().trim().min(1).max(200).optional(), baseSku: z.string().trim().min(1).max(80).optional(), categoryId: publicId.optional(), brandId: publicId.nullable().optional(), description: z.string().max(10000).nullable().optional(), purchaseCost: money.optional(), sellingPrice: z.union([z.string().trim().min(1).max(32), z.number().finite()]).optional(), discountPrice: money.optional(), seoTitle: z.string().max(180).nullable().optional(), seoDescription: z.string().max(320).nullable().optional(), images: z.object({ primaryUploadId: publicId.nullable().optional(), primaryUrl: z.string().url().max(2048).nullable().optional(), gallery: z.array(z.object({ uploadId: publicId.nullable().optional(), url: z.string().url().max(2048).nullable().optional(), position: z.number().int().min(0).max(1000) }).strict()).max(20).optional() }).strict().optional(), variantChanges: z.object({ apply: z.literal(true), attributes: z.array(z.object({ attributeId: publicId, valueIds: z.array(publicId).min(1).max(500) }).strict()).max(12), variants: z.array(z.object({ combination: z.array(publicId).max(12), sku: z.string().trim().min(1).max(100) }).strict()).max(500) }).strict().optional() }).strict().refine((value) => Object.keys(value).some((key) => key !== "version"), "Provide product fields to update.");
function productId(request: Request) { const id = new URL(request.url).pathname.split("/").at(-1) ?? ""; try { return decodeURIComponent(id); } catch { throw new ApiHttpError(404, "NOT_FOUND", "The product was not found."); } }
export const GET = withPermissionApi("products.view", async (request, context) => {
  const id = productId(request); if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The product was not found.");
  try {
    const result = await getProduct(id); const canViewCosts = context.user.permissions.includes("costs.view");
    if (!canViewCosts) { const product = { ...result.data } as Record<string, unknown>; delete product.purchaseCost; const variants = (product.variants as Array<Record<string, unknown>>).map((source) => { const variant = { ...source }; delete variant.purchaseCostOverride; delete variant.averageCost; return variant; }); return apiSuccessResponse({ product: { ...product, variants } }, context.requestId); }
    return apiSuccessResponse({ product: result.data }, context.requestId);
  } catch (error) { if (error instanceof ProductCommandError) throw productApiError(error); throw error; }
});

export const PATCH = withPermissionApi("products.edit", async (request, context) => {
  assertSameOrigin(request);
  const id = productId(request); if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The product was not found.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 100_000)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = patchSchema.safeParse(body); if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter valid product fields.", Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join(".") || "body", issue.message])));
  if (!context.user.permissions.includes("costs.view") && parsed.data.purchaseCost !== undefined) throw new ApiHttpError(403, "FORBIDDEN", "Purchase Cost requires the costs.view permission.");
  const { images, ...fields } = parsed.data;
  try {
    const result = await patchProduct(id, { ...fields, ...(images?.primaryUploadId !== undefined ? { primaryUploadId: images.primaryUploadId } : {}), ...(images?.primaryUrl !== undefined ? { primaryUrl: images.primaryUrl } : {}), ...(images?.gallery !== undefined ? { gallery: images.gallery } : {}) }, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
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
