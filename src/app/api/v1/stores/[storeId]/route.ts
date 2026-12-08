import { z } from "zod";
import { StoreAdminError, getStoreDetail, updateStore } from "@/backend/modules/settings/application/store-admin-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withAuthenticatedApi, withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
import { throwStoreAdminApiError } from "@/backend/modules/settings/transport/store-admin-api-errors";

export const runtime = "nodejs";
const idempotencyKeyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const updateSchema = z.object({
  version: z.number().int().min(1),
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().min(1).max(30).transform((value) => value.toUpperCase()),
  type: z.enum(["store", "warehouse"]),
  address: z.string().trim().max(10_000).nullable(),
  phone: z.string().trim().max(30).nullable(),
  status: z.enum(["active", "inactive"]),
}).strict();

function storeIdFromRequest(request: Request): string {
  const segment = new URL(request.url).pathname.split("/").at(-1) ?? "";
  try { return decodeURIComponent(segment); }
  catch { throw new ApiHttpError(404, "NOT_FOUND", "The store was not found."); }
}

export const GET = withAuthenticatedApi(async (request, context) => {
  const storeId = storeIdFromRequest(request);
  if (storeId.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The store was not found.");
  const store = await getStoreDetail(storeId);
  if (!store) throw new ApiHttpError(404, "NOT_FOUND", "The store was not found.");
  if (context.user.role.name !== "Administrator" &&
      (!context.user.assignedStores.some(({ id }) => id === storeId) || store.status !== "active")) {
    throw new ApiHttpError(404, "NOT_FOUND", "The store was not found.");
  }
  return apiSuccessResponse({ store }, context.requestId);
});

export const PATCH = withPermissionApi("settings.manage", async (request, context) => {
  assertSameOrigin(request);
  const storeId = storeIdFromRequest(request);
  if (storeId.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The store was not found.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  }
  const key = request.headers.get("Idempotency-Key");
  if (!key || !idempotencyKeyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown;
  try { body = JSON.parse(await readUtf8Body(request, 16 * 1024)); }
  catch (error) {
    if (error instanceof ApiHttpError) throw error;
    throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON.");
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0]?.toString() ?? "_request";
      (fields[field] ??= []).push(issue.message);
    }
    throw new ApiHttpError(422, "VALIDATION_ERROR", "Check the submitted fields.", fields);
  }
  try {
    const result = await updateStore(storeId, parsed.data, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) {
    if (error instanceof StoreAdminError) throwStoreAdminApiError(error);
    throw error;
  }
});
