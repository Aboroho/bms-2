import { z } from "zod";
import { getTransfer, TransferCommandError, transitionTransfer } from "@/backend/modules/inventory/application/transfer-service";
import { transferApiError } from "@/backend/modules/inventory/transport/transfer-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { requirePermission, requireStoreAccess } from "@/backend/shared/transport/authorization";
import { withAuthenticatedApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const baseSchema = z.object({ version: z.number().int().min(1), confirmation: z.boolean().optional(), receivedAt: z.string().datetime({ offset: true }).optional(), note: z.string().trim().max(500).nullable().optional(), cancellationReason: z.string().trim().max(500).nullable().optional() }).strict();
export const POST = withAuthenticatedApi(async (request, context) => {
  assertSameOrigin(request);
  const segments = new URL(request.url).pathname.split("/"), id = segments.at(-2) ?? "", action = segments.at(-1) ?? "";
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id) || !["confirm", "receive", "cancel"].includes(action)) throw new ApiHttpError(404, "NOT_FOUND", "The transfer action was not found.");
  const operation = action as "confirm" | "receive" | "cancel";
  requirePermission(context.user, operation === "receive" ? "transfers.receive" : "transfers.create");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 8_192)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = baseSchema.safeParse(body); if (!parsed.success || (operation === "confirm" && parsed.data.confirmation !== true)) throw new ApiHttpError(422, "VALIDATION_ERROR", "Provide the current transfer version and required confirmation.");
  try {
    const current = await getTransfer(id);
    const storeId = operation === "receive" ? current.transfer.destinationStore.publicId : current.transfer.sourceStore.publicId;
    requireStoreAccess(context.user, storeId, { mode: "write" });
    const result = await transitionTransfer(id, operation, parsed.data, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) { if (error instanceof TransferCommandError) throw transferApiError(error); throw error; }
});
