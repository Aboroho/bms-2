import { z } from "zod";
import { ProductCommandError, createProduct, listProducts } from "@/backend/modules/catalog/application/product-service";
import { productApiError } from "@/backend/modules/catalog/transport/product-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const publicId = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/i);
const money = z.union([z.string().trim().min(1).max(32), z.number().finite()]).nullable().optional();
const schema = z.object({
  title: z.string().trim().min(1).max(180), slug: z.string().trim().min(1).max(200).optional(), baseSku: z.string().trim().min(1).max(80),
  categoryId: publicId, brandId: publicId.nullable().optional(), description: z.string().max(10000).nullable().optional(), status: z.enum(["active", "inactive", "archived"]).default("active"),
  purchaseCost: money, sellingPrice: z.union([z.string().trim().min(1).max(32), z.number().finite()]), discountPrice: money,
  seoTitle: z.string().max(180).nullable().optional(), seoDescription: z.string().max(320).nullable().optional(),
  images: z.object({ primaryUploadId: publicId.nullable().optional(), primaryUrl: z.string().url().max(2048).nullable().optional(), gallery: z.array(z.object({ uploadId: publicId.nullable().optional(), url: z.string().url().max(2048).nullable().optional(), position: z.number().int().min(0).max(1000) }).strict()).max(20).default([]) }).strict().optional(),
  attributes: z.array(z.object({ attributeId: publicId, valueIds: z.array(publicId).min(1).max(100) }).strict()).max(10).default([]),
  variants: z.array(z.object({ combination: z.array(publicId).max(10), sku: z.string().trim().min(1).max(100), purchaseCostOverride: money, sellingPriceOverride: money, discountPriceOverride: money, lowStockThreshold: z.number().int().min(0).max(4294967295).nullable().optional(), status: z.enum(["active", "inactive", "archived"]).default("active") }).strict()).max(500).default([]),
}).strict();

function stripCosts<T extends { purchaseCost?: unknown; variants?: Array<Record<string, unknown>> }>(product: T, canViewCosts: boolean): T {
  if (canViewCosts) return product;
  const safe = { ...product } as T & Record<string, unknown>;
  delete safe.purchaseCost;
  safe.variants = product.variants?.map((source) => { const variant = { ...source }; delete variant.purchaseCostOverride; delete variant.averageCost; return variant; });
  return safe;
}

export const GET = withPermissionApi("products.view", async (request, context) => {
  const url = new URL(request.url); const pageRaw = url.searchParams.get("page") ?? "1", perPageRaw = url.searchParams.get("perPage") ?? "25";
  const page = Number(pageRaw), perPage = Number(perPageRaw); if (!Number.isInteger(page) || page < 1 || page > 1_000_000 || !Number.isInteger(perPage) || perPage < 1 || perPage > 100) throw new ApiHttpError(400, "INVALID_QUERY", "Page and perPage must be valid positive integers.");
  const statusRaw = url.searchParams.get("status"); if (statusRaw && !["active", "inactive", "archived"].includes(statusRaw)) throw new ApiHttpError(400, "INVALID_QUERY", "The status filter is invalid.");
  const categoryId = url.searchParams.get("categoryId"), brandId = url.searchParams.get("brandId"), search = url.searchParams.get("search"), discountRaw = url.searchParams.get("hasDiscountPrice");
  if ((categoryId && !publicId.safeParse(categoryId).success) || (brandId && !publicId.safeParse(brandId).success) || (search && search.length > 100) || (discountRaw && !["true", "false"].includes(discountRaw))) throw new ApiHttpError(400, "INVALID_QUERY", "One or more filters are invalid.");
  const result = await listProducts({ page, perPage, status: statusRaw as "active" | "inactive" | "archived" | undefined, categoryId: categoryId || undefined, brandId: brandId || undefined, search: search || undefined, hasDiscountPrice: discountRaw ? discountRaw === "true" : undefined });
  const canViewCosts = context.user.permissions.includes("costs.view");
  return apiSuccessResponse({ ...result, data: result.data.map((product) => stripCosts(product, canViewCosts)) }, context.requestId);
});

export const POST = withPermissionApi("products.create", async (request, context) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 1_000_000)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = schema.safeParse(body); if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter valid product and variant details.", Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join(".") || "body", issue.message])));
  if (!context.user.permissions.includes("costs.view") && (parsed.data.purchaseCost != null || parsed.data.variants.some((variant) => variant.purchaseCostOverride != null))) throw new ApiHttpError(403, "FORBIDDEN", "Cost fields require the costs.view permission.");
  const { images, ...fields } = parsed.data;
  try {
    const result = await createProduct({ ...fields, brandId: fields.brandId ?? null, description: fields.description ?? null, purchaseCost: fields.purchaseCost ?? null, discountPrice: fields.discountPrice ?? null, seoTitle: fields.seoTitle ?? null, seoDescription: fields.seoDescription ?? null, primaryUploadId: images?.primaryUploadId ?? null, primaryUrl: images?.primaryUrl ?? null, gallery: images?.gallery ?? [] }, context.user.id, key);
    return apiSuccessResponse(stripCosts(result.data as { purchaseCost?: unknown; variants?: Array<Record<string, unknown>> }, context.user.permissions.includes("costs.view")), context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) { if (error instanceof ProductCommandError) throw productApiError(error); throw error; }
});
