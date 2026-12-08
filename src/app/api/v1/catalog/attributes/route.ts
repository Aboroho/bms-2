import { z } from "zod";
import { AttributeCommandError, createAttribute, listAttributes } from "@/backend/modules/catalog/application/attribute-service";
import { attributeApiError } from "@/backend/modules/catalog/transport/attribute-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const schema = z.object({ name: z.string().trim().min(1).max(40), status: z.enum(["active", "inactive"]).default("active") }).strict();
export const GET = withPermissionApi("catalog_settings.manage", async (_request, context) => apiSuccessResponse(await listAttributes(), context.requestId));
export const POST = withPermissionApi("catalog_settings.manage", async (request, context) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key");
  if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown;
  try { body = JSON.parse(await readUtf8Body(request, 8 * 1024)); }
  catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter an attribute name of at most 40 characters.");
  try {
    const result = await createAttribute(parsed.data, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) { if (error instanceof AttributeCommandError) throw attributeApiError(error); throw error; }
});
