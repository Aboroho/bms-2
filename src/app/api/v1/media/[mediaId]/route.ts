import { deleteMedia, getMedia } from "@/backend/modules/catalog/application/media-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withAuthenticatedApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
function mediaId(request: Request) { const value = new URL(request.url).pathname.split("/").at(-1) ?? ""; try { return decodeURIComponent(value); } catch { throw new ApiHttpError(404, "NOT_FOUND", "The media file was not found."); } }
function canManage(context: { user: { permissions: string[] } }) { return context.user.permissions.some((permission) => ["products.edit", "catalog_settings.manage", "settings.manage", "products.view"].includes(permission)); }
export const GET = withAuthenticatedApi(async (request, context) => {
  if (!canManage(context)) throw new ApiHttpError(403, "FORBIDDEN", "You do not have permission to view this media file.");
  const id = mediaId(request); if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The media file was not found.");
  return apiSuccessResponse(await getMedia(id), context.requestId);
});
export const DELETE = withAuthenticatedApi(async (request, context) => {
  assertSameOrigin(request);
  if (!context.user.permissions.some((permission) => ["products.edit", "catalog_settings.manage", "settings.manage"].includes(permission))) throw new ApiHttpError(403, "FORBIDDEN", "You do not have permission to delete media.");
  const id = mediaId(request); if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The media file was not found.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  const result = await deleteMedia(id, context.user.id, key);
  return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
});
