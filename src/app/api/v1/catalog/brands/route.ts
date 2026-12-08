import { z } from "zod";
import { BrandCommandError, createBrand, listBrands } from "@/backend/modules/catalog/application/brand-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
import { brandApiError } from "@/backend/modules/catalog/transport/brand-api-errors";

export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const schema = z.object({ name: z.string().trim().min(1).max(120), status: z.enum(["active", "inactive"]).default("active") }).strict();

export const GET = withPermissionApi("catalog_settings.manage", async (request, context) => {
  const url = new URL(request.url);
  const statusParam = url.searchParams.get("status");
  if (statusParam && statusParam !== "active" && statusParam !== "inactive") throw new ApiHttpError(400, "INVALID_QUERY", "The status filter is invalid.");
  const search = url.searchParams.get("search")?.trim();
  if (search && search.length > 100) throw new ApiHttpError(400, "INVALID_QUERY", "Search must be 100 characters or fewer.");
  const status: "active" | "inactive" | undefined = statusParam === "active" || statusParam === "inactive" ? statusParam : undefined;
  const brands = await listBrands({ status, search: search || undefined });
  return apiSuccessResponse(brands, context.requestId);
});

export const POST = withPermissionApi("catalog_settings.manage", async (request, context) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key");
  if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown;
  try { body = JSON.parse(await readUtf8Body(request, 8 * 1024)); }
  catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter a valid brand name and status.", { name: parsed.error.issues.map(({ message }) => message) });
  try {
    const result = await createBrand(parsed.data, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) {
    if (error instanceof BrandCommandError) throw brandApiError(error);
    throw error;
  }
});
