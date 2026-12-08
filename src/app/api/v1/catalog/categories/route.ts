import { z } from "zod";
import { CategoryCommandError, createCategory, listCategoryTree } from "@/backend/modules/catalog/application/category-service";
import { categoryApiError } from "@/backend/modules/catalog/transport/category-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const createSchema = z.object({ name: z.string().trim().min(1).max(120), parentId: z.string().length(26).nullable().optional().transform((value) => value ?? null), status: z.enum(["active", "inactive"]).default("active") }).strict();

export const GET = withPermissionApi("catalog_settings.manage", async (_request, context) => apiSuccessResponse(await listCategoryTree(), context.requestId));

export const POST = withPermissionApi("catalog_settings.manage", async (request, context) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key");
  if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown;
  try { body = JSON.parse(await readUtf8Body(request, 8 * 1024)); }
  catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter a valid category name, parent, and status.");
  try {
    const result = await createCategory(parsed.data, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) { if (error instanceof CategoryCommandError) throw categoryApiError(error); throw error; }
});
