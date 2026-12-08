import { z } from "zod";
import { StoreAdminError, updateStore } from "@/backend/modules/settings/application/store-admin-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
import { throwStoreAdminApiError } from "./store-admin-api-errors";

const keyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const bodySchema = z.object({ version: z.number().int().min(1) }).strict();

export function createStoreStatusHandler(status: "active" | "inactive") {
  return withPermissionApi("settings.manage", async (request, context) => {
    assertSameOrigin(request);
    const segment = new URL(request.url).pathname.split("/").at(-2) ?? "";
    let storeId: string;
    try { storeId = decodeURIComponent(segment); }
    catch { throw new ApiHttpError(404, "NOT_FOUND", "The store was not found."); }
    if (storeId.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The store was not found.");
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
    }
    const key = request.headers.get("Idempotency-Key");
    if (!key || !keyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
    let body: unknown;
    try { body = JSON.parse(await readUtf8Body(request, 4 * 1024)); }
    catch (error) {
      if (error instanceof ApiHttpError) throw error;
      throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON.");
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) throw new ApiHttpError(422, "VALIDATION_ERROR", "Send the current store version.", { version: "A valid version is required." });
    const action = status === "active" ? "activate" : "deactivate";
    try {
      const result = await updateStore(storeId, { version: parsed.data.version, status }, context.user.id, key, `POST:/api/v1/stores/${storeId}/${action}`);
      return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
    } catch (error) {
      if (error instanceof StoreAdminError) throwStoreAdminApiError(error);
      throw error;
    }
  });
}
