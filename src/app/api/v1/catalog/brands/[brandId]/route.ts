import { z } from "zod";
import { BrandCommandError, deleteBrand, getBrandDetail, updateBrand } from "@/backend/modules/catalog/application/brand-service";
import { brandApiError } from "@/backend/modules/catalog/transport/brand-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const updateSchema = z.object({ version: z.number().int().min(1), name: z.string().trim().min(1).max(120), status: z.enum(["active", "inactive"]) }).strict();
function brandId(request: Request) { const id = new URL(request.url).pathname.split("/").at(-1) ?? ""; try { return decodeURIComponent(id); } catch { throw new ApiHttpError(404, "NOT_FOUND", "The brand was not found."); } }

export const GET = withPermissionApi("catalog_settings.manage", async (request, context) => {
  const id = brandId(request);
  if (id.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The brand was not found.");
  const brand = await getBrandDetail(id);
  if (!brand) throw new ApiHttpError(404, "NOT_FOUND", "The brand was not found.");
  return apiSuccessResponse({ brand }, context.requestId);
});

export const PATCH = withPermissionApi("catalog_settings.manage", async (request, context) => {
  assertSameOrigin(request);
  const id = brandId(request);
  if (id.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The brand was not found.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key");
  if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown;
  try { body = JSON.parse(await readUtf8Body(request, 8 * 1024)); }
  catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter a valid brand name and status.");
  try {
    const result = await updateBrand(id, parsed.data, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) { if (error instanceof BrandCommandError) throw brandApiError(error); throw error; }
});

export const DELETE = withPermissionApi("catalog_settings.manage", async (request, context) => {
  assertSameOrigin(request);
  const id = brandId(request);
  if (id.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The brand was not found.");
  const key = request.headers.get("Idempotency-Key");
  if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  try {
    const result = await deleteBrand(id, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) { if (error instanceof BrandCommandError) throw brandApiError(error); throw error; }
});
