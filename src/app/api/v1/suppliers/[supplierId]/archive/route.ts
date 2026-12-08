import { z } from "zod";
import { archiveSupplier, SupplierCommandError } from "@/backend/modules/purchasing/application/supplier-service";
import { supplierApiError } from "@/backend/modules/purchasing/transport/supplier-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const schema = z.object({ version: z.number().int().min(1) }).strict();
export const POST = withPermissionApi("suppliers.manage", async (request, context) => {
  assertSameOrigin(request);
  const raw = new URL(request.url).pathname.split("/").at(-2) ?? ""; let id: string; try { id = decodeURIComponent(raw); } catch { throw new ApiHttpError(404, "NOT_FOUND", "The supplier was not found."); }
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The supplier was not found.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 8_192)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = schema.safeParse(body); if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Provide the current supplier version.");
  try { const result = await archiveSupplier(id, parsed.data, context.user.id, key); return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status); }
  catch (error) { if (error instanceof SupplierCommandError) throw supplierApiError(error); throw error; }
});
