import { uploadMedia } from "@/backend/modules/catalog/application/media-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withAuthenticatedApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
function requireMediaPermission(context: { user: { permissions: string[] } }) {
  if (!context.user.permissions.some((permission) => ["products.edit", "catalog_settings.manage", "settings.manage"].includes(permission))) throw new ApiHttpError(403, "FORBIDDEN", "You do not have permission to upload or manage media.");
}
async function boundedBody(request: Request, max: number) {
  if (!request.body) throw new ApiHttpError(400, "EMPTY_BODY", "Upload an image file.");
  const reader = request.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
  while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > max) { await reader.cancel(); throw new ApiHttpError(413, "FILE_TOO_LARGE", "Images must be smaller than 5 MB."); } chunks.push(value); }
  const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; } return bytes;
}
export const POST = withAuthenticatedApi(async (request, context) => {
  assertSameOrigin(request); requireMediaPermission(context);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data;")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Upload an image using multipart/form-data.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  const bytes = await boundedBody(request, 5 * 1024 * 1024 + 128 * 1024);
  let form: FormData; try { form = await new Request(request.url, { method: "POST", headers: request.headers, body: bytes }).formData(); } catch { throw new ApiHttpError(400, "INVALID_MULTIPART", "The upload form is invalid."); }
  const file = form.get("file"); if (!(file instanceof File)) throw new ApiHttpError(422, "FILE_REQUIRED", "Select an image file to upload.");
  if (file.size > 5 * 1024 * 1024) throw new ApiHttpError(413, "FILE_TOO_LARGE", "Images must be smaller than 5 MB.");
  const result = await uploadMedia({ fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()), claimedType: file.type }, context.user.id, key);
  return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
});
