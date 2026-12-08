import { readMediaContent } from "@/backend/modules/catalog/application/media-service";
import { withAuthenticatedApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError } from "@/backend/shared/transport/api-handler";
export const runtime = "nodejs";
export const GET = withAuthenticatedApi(async (request, context) => {
  if (!context.user.permissions.some((permission) => ["products.view", "products.edit", "catalog_settings.manage", "settings.manage"].includes(permission))) throw new ApiHttpError(403, "FORBIDDEN", "You do not have permission to view this media file.");
  const value = new URL(request.url).pathname.split("/").at(-2) ?? ""; let id: string; try { id = decodeURIComponent(value); } catch { throw new ApiHttpError(404, "NOT_FOUND", "The media file was not found."); }
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The media file was not found.");
  return readMediaContent(id);
});
