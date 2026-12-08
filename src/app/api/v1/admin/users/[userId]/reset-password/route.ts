import { z } from "zod";
import { AdminPasswordResetError, resetUserPasswordByAdmin } from "@/backend/modules/access-control/application/admin-password-reset-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";
const idempotencyKeyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const resetSchema = z.object({
  version: z.number().int().min(1),
  temporaryPassword: z.string().min(12).max(1024),
}).strict();

export const POST = withPermissionApi("users.manage", async (request, context) => {
  assertSameOrigin(request);
  const segment = new URL(request.url).pathname.split("/").at(-2) ?? "";
  let userId: string;
  try { userId = decodeURIComponent(segment); }
  catch { throw new ApiHttpError(404, "NOT_FOUND", "The user was not found."); }
  if (userId.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The user was not found.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  }
  const key = request.headers.get("Idempotency-Key");
  if (!key || !idempotencyKeyPattern.test(key)) {
    throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  }
  let body: unknown;
  try { body = JSON.parse(await readUtf8Body(request, 8 * 1024)); }
  catch (error) {
    if (error instanceof ApiHttpError) throw error;
    throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON.");
  }
  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0]?.toString() ?? "_request";
      (fields[field] ??= []).push(issue.message);
    }
    throw new ApiHttpError(422, "VALIDATION_ERROR", "Check the submitted fields.", fields);
  }
  try {
    const result = await resetUserPasswordByAdmin(userId, parsed.data, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) {
    if (error instanceof AdminPasswordResetError) {
      if (error.reason === "USER_NOT_FOUND") throw new ApiHttpError(404, "NOT_FOUND", "The user was not found.");
      if (error.reason === "VERSION_CONFLICT") throw new ApiHttpError(409, "VERSION_CONFLICT", "This user changed. Reload before resetting the password.");
      if (error.reason === "IDEMPOTENCY_REUSED") throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
      if (error.reason === "ACTOR_UNAVAILABLE") throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
      throw new ApiHttpError(409, "CONCURRENT_REQUEST", "The password could not be reset due to a concurrent request.");
    }
    throw error;
  }
});
