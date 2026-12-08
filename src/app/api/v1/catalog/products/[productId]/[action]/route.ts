import { z } from "zod";
import { ProductCommandError, setProductStatus } from "@/backend/modules/catalog/application/product-service";
import { productApiError } from "@/backend/modules/catalog/transport/product-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { requirePermission, withAuthenticatedApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const schema = z.object({ version: z.number().int().min(1) }).strict();
export const POST = withAuthenticatedApi(async (request, context) => {
  assertSameOrigin(request);
  const segments = new URL(request.url).pathname.split("/"); const productRaw = segments.at(-2), actionRaw = segments.at(-1);
  let productId: string; try { productId = decodeURIComponent(productRaw ?? ""); } catch { throw new ApiHttpError(404, "NOT_FOUND", "The product was not found."); }
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(productId)) throw new ApiHttpError(404, "NOT_FOUND", "The product was not found.");
  if (!["activate", "deactivate", "archive", "restore"].includes(actionRaw ?? "")) throw new ApiHttpError(404, "NOT_FOUND", "The product action was not found.");
  const action = actionRaw as "activate" | "deactivate" | "archive" | "restore";
  requirePermission(context.user, action === "archive" ? "products.archive" : action === "restore" ? "products.restore" : "products.edit");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 8_192)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = schema.safeParse(body); if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Provide the current product version.");
  try { const result = await setProductStatus(productId, action, parsed.data, context.user.id, key); return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status); }
  catch (error) { if (error instanceof ProductCommandError) throw productApiError(error); throw error; }
});
