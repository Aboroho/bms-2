import { z } from "zod";
import { deleteSupplier, getSupplier, SupplierCommandError, updateSupplier } from "@/backend/modules/purchasing/application/supplier-service";
import { supplierApiError } from "@/backend/modules/purchasing/transport/supplier-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const updateSchema = z.object({ version: z.number().int().min(1), name: z.string().trim().min(1).max(160), phone: z.string().trim().max(30).nullable(), email: z.string().trim().email().max(190).nullable(), address: z.string().trim().max(5000).nullable(), note: z.string().trim().max(5000).nullable(), status: z.enum(["active", "inactive"]) }).strict();
function supplierId(request: Request) { const id = new URL(request.url).pathname.split("/").at(-1) ?? ""; try { return decodeURIComponent(id); } catch { throw new ApiHttpError(404, "NOT_FOUND", "The supplier was not found."); } }
export const GET = withPermissionApi("suppliers.view", async (request, context) => {
  const id = supplierId(request); if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The supplier was not found.");
  try { const result = await getSupplier(id); if (!context.user.permissions.includes("costs.view")) { const recentPurchases = result.recentPurchases.map((purchase) => { const safe: Record<string, unknown> = { ...purchase }; delete safe.totalCost; return safe; }); return apiSuccessResponse({ supplier: result.supplier, recentPurchases }, context.requestId); } return apiSuccessResponse(result, context.requestId); }
  catch (error) { if (error instanceof SupplierCommandError) throw supplierApiError(error); throw error; }
});
export const PATCH = withPermissionApi("suppliers.manage", async (request, context) => {
  assertSameOrigin(request); const id = supplierId(request); if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The supplier was not found.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 32_768)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = updateSchema.safeParse(body); if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter valid supplier details.");
  try { const result = await updateSupplier(id, parsed.data, context.user.id, key); return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status); }
  catch (error) { if (error instanceof SupplierCommandError) throw supplierApiError(error); throw error; }
});
export const DELETE = withPermissionApi("suppliers.manage", async (request, context) => {
  assertSameOrigin(request); const id = supplierId(request); if (!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) throw new ApiHttpError(404, "NOT_FOUND", "The supplier was not found.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  const version = Number(new URL(request.url).searchParams.get("version")); if (!Number.isInteger(version) || version < 1) throw new ApiHttpError(400, "INVALID_VERSION", "Provide the current supplier version.");
  try { const result = await deleteSupplier(id, { version }, context.user.id, key); return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status); }
  catch (error) { if (error instanceof SupplierCommandError) throw supplierApiError(error); throw error; }
});
