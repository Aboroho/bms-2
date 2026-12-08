import { z } from "zod";
import { createTransfer, listTransfers, TransferCommandError } from "@/backend/modules/inventory/application/transfer-service";
import { transferApiError } from "@/backend/modules/inventory/transport/transfer-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { requireStoreAccess } from "@/backend/shared/transport/authorization";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const publicId = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/i);
const schema = z.object({ sourceStoreId: publicId, destinationStoreId: publicId, note: z.string().trim().max(500).nullable().optional(), lines: z.array(z.object({ variantId: publicId, quantity: z.number().int().min(1).max(4294967295) }).strict()).min(1).max(200) }).strict();
export const GET = withPermissionApi("transfers.view", async (request, context) => {
  const url = new URL(request.url), storeId = url.searchParams.get("storeId") ?? undefined, statusRaw = url.searchParams.get("status") ?? undefined;
  const page = Number(url.searchParams.get("page") ?? "1"), perPage = Number(url.searchParams.get("perPage") ?? "25");
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(perPage) || perPage < 1 || perPage > 100 || (storeId && !publicId.safeParse(storeId).success) || (statusRaw && !["draft", "in_transit", "received", "cancelled"].includes(statusRaw))) throw new ApiHttpError(400, "INVALID_QUERY", "One or more transfer filters are invalid.");
  if (storeId) requireStoreAccess(context.user, storeId, { mode: "read" });
  const storeIds = storeId || context.user.role.name === "Administrator" ? undefined : context.user.assignedStores.map((store) => store.id);
  const result = await listTransfers({ storeId, storeIds, status: statusRaw as "draft" | "in_transit" | "received" | "cancelled" | undefined, page, perPage });
  return apiSuccessResponse(result.data, context.requestId, result.meta);
});
export const POST = withPermissionApi("transfers.create", async (request, context) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 100_000)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = schema.safeParse(body); if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter valid transfer details.", Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join(".") || "body", issue.message])));
  requireStoreAccess(context.user, parsed.data.sourceStoreId, { mode: "write" });
  try { const result = await createTransfer(parsed.data, context.user.id, key); return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status); }
  catch (error) { if (error instanceof TransferCommandError) throw transferApiError(error); throw error; }
});
