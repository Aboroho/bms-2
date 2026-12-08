import { z } from "zod";
import { validateExternalImageUrl } from "@/backend/modules/catalog/application/media-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withAuthenticatedApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
export const runtime = "nodejs";
export const POST = withAuthenticatedApi(async (request, context) => {
  assertSameOrigin(request);
  if (!context.user.permissions.some((permission) => ["products.edit", "catalog_settings.manage", "settings.manage"].includes(permission))) throw new ApiHttpError(403, "FORBIDDEN", "You do not have permission to validate product media.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 4_096)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = z.object({ url: z.string().trim().min(1).max(2048) }).strict().safeParse(body);
  if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter a valid image URL.");
  return apiSuccessResponse({ url: validateExternalImageUrl(parsed.data.url), validated: true, contentFetched: false }, context.requestId);
});
