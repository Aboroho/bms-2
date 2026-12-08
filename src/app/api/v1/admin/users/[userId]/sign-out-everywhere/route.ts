import { UserAdminCommandError, signOutUserEverywhere } from "@/backend/modules/access-control/application/user-admin-command-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";

export const runtime = "nodejs";
const idempotencyKeyPattern = /^[A-Za-z0-9._:-]{8,100}$/;

export const POST = withPermissionApi("users.manage", async (request, context) => {
  assertSameOrigin(request);
  const segment = new URL(request.url).pathname.split("/").at(-2) ?? "";
  let userId: string;
  try { userId = decodeURIComponent(segment); }
  catch { throw new ApiHttpError(404, "NOT_FOUND", "The user was not found."); }
  if (userId.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The user was not found.");
  const key = request.headers.get("Idempotency-Key");
  if (!key || !idempotencyKeyPattern.test(key)) {
    throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  }
  try {
    const result = await signOutUserEverywhere(userId, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) {
    if (error instanceof UserAdminCommandError) {
      if (error.reason === "USER_NOT_FOUND") throw new ApiHttpError(404, "NOT_FOUND", "The user was not found.");
      if (error.reason === "IDEMPOTENCY_REUSED") {
        throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
      }
      if (error.reason === "ACTOR_UNAVAILABLE") throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
      throw new ApiHttpError(409, "CONCURRENT_REQUEST", "The sessions could not be revoked due to a concurrent request.");
    }
    throw error;
  }
});
