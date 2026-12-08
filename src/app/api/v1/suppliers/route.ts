import { z } from "zod";
import { createSupplier, listSuppliers, SupplierCommandError } from "@/backend/modules/purchasing/application/supplier-service";
import { supplierApiError } from "@/backend/modules/purchasing/transport/supplier-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
export const runtime = "nodejs";
const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const schema = z.object({ name: z.string().trim().min(1).max(160), phone: z.string().trim().max(30).nullable().optional(), email: z.string().trim().email().max(190).nullable().optional(), address: z.string().trim().max(5000).nullable().optional(), note: z.string().trim().max(5000).nullable().optional(), status: z.enum(["active", "inactive", "archived"]).default("active") }).strict();
export const GET = withPermissionApi("suppliers.view", async (request, context) => {
  const url = new URL(request.url), search = url.searchParams.get("search") ?? undefined, statusRaw = url.searchParams.get("status") ?? undefined, page = Number(url.searchParams.get("page") ?? "1"), perPage = Number(url.searchParams.get("perPage") ?? "25");
  if ((search && search.length > 100) || (statusRaw && !["active", "inactive", "archived"].includes(statusRaw)) || !Number.isInteger(page) || page < 1 || !Number.isInteger(perPage) || perPage < 1 || perPage > 100) throw new ApiHttpError(400, "INVALID_QUERY", "One or more supplier filters are invalid.");
  const result = await listSuppliers({ search, status: statusRaw as "active" | "inactive" | "archived" | undefined, page, perPage }); return apiSuccessResponse(result.data, context.requestId, result.meta);
});
export const POST = withPermissionApi("suppliers.manage", async (request, context) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  const key = request.headers.get("Idempotency-Key"); if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown; try { body = JSON.parse(await readUtf8Body(request, 32_768)); } catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
  const parsed = schema.safeParse(body); if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter valid supplier details.", Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join(".") || "body", issue.message])));
  try { const result = await createSupplier(parsed.data, context.user.id, key); return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status); }
  catch (error) { if (error instanceof SupplierCommandError) throw supplierApiError(error); throw error; }
});
