import { z } from "zod";
import { AttributeCommandError, createAttributeValue } from "@/backend/modules/catalog/application/attribute-service";
import { attributeApiError } from "@/backend/modules/catalog/transport/attribute-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const skuSchema = z.string().trim().max(6).regex(/^[A-Za-z0-9]*$/).transform((value) => value.toUpperCase()).nullable().optional().transform((value) => value || null);
const colourSchema = z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional().transform((value) => value || null);
const schema = z.object({
  value: z.string().trim().min(1).max(100), skuCode: skuSchema, colourHex: colourSchema,
  position: z.number().int().min(0).max(100_000).default(0), status: z.enum(["active", "inactive"]).default("active"),
}).strict();

export const POST = withPermissionApi("catalog_settings.manage", async (request, context) => {
  assertSameOrigin(request);
  const id = new URL(request.url).pathname.split("/").at(-2) ?? "";
  let attributeId: string; try { attributeId = decodeURIComponent(id); } catch { throw new ApiHttpError(404, "NOT_FOUND", "The attribute was not found."); }
  if (attributeId.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The attribute was not found.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 8 * 1024)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = schema.safeParse(body); if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Check the attribute value fields.");
  try {
    const result = await createAttributeValue(attributeId, { value: parsed.data.value, skuCode: parsed.data.skuCode, colourHex: parsed.data.colourHex, sortOrder: parsed.data.position, status: parsed.data.status }, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) { if (error instanceof AttributeCommandError) throw attributeApiError(error); throw error; }
});
