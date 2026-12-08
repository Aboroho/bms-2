import { getTransfer, TransferCommandError, updateTransferDraft } from "@/backend/modules/inventory/application/transfer-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { requireStoreAccess } from "@/backend/shared/transport/authorization";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
import { z } from "zod";
import { transferApiError } from "@/backend/modules/inventory/transport/transfer-api-errors";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const publicId = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/i);
const patchSchema = z.object({ version: z.number().int().min(1), sourceStoreId: publicId, destinationStoreId: publicId, note: z.string().trim().max(500).nullable().optional(), lines: z.array(z.object({ variantId: publicId, quantity: z.number().int().min(1).max(4294967295) }).strict()).min(1).max(200) }).strict();
export const GET = withPermissionApi("transfers.view", async (request, context) => {
  const id = new URL(request.url).pathname.split("/").at(-1) ?? "";
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The transfer was not found.");
  try { const result = await getTransfer(id); if (context.user.role.name !== "Administrator" && !context.user.assignedStores.some((store) => store.id === result.transfer.sourceStore.publicId || store.id === result.transfer.destinationStore.publicId)) throw new ApiHttpError(404, "NOT_FOUND", "The transfer was not found."); return apiSuccessResponse(result, context.requestId); }
  catch (error) { if (error instanceof TransferCommandError) throw transferApiError(error); throw error; }
});
export const PATCH = withPermissionApi("transfers.create", async (request, context) => {
  assertSameOrigin(request);
  const id = new URL(request.url).pathname.split("/").at(-1) ?? "";
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The transfer was not found.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 100_000)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = patchSchema.safeParse(body); if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter valid draft transfer details.");
  try {
    const current = await getTransfer(id);
    requireStoreAccess(context.user, current.transfer.sourceStore.publicId, { mode: "write" });
    requireStoreAccess(context.user, parsed.data.sourceStoreId, { mode: "write" });
    const result = await updateTransferDraft(id, parsed.data, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) { if (error instanceof TransferCommandError) throw transferApiError(error); throw error; }
});
