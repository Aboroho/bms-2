import { z } from "zod";
import { duplicateRole, RoleCommandError } from "@/backend/modules/access-control/application/role-command-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";
const idempotencyKeyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const schema = z.object({ name: z.string().trim().min(1).max(100) }).strict();

export const POST = withPermissionApi("roles.manage", async (request, context) => {
  assertSameOrigin(request);
  const roleId = new URL(request.url).pathname.split("/").at(-2) ?? "";
  if (roleId.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The role was not found.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  }
  const key = request.headers.get("Idempotency-Key");
  if (!key || !idempotencyKeyPattern.test(key)) {
    throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  }
  let body: unknown;
  try {
    body = JSON.parse(await readUtf8Body(request, 4 * 1024));
  } catch (error) {
    if (error instanceof ApiHttpError) throw error;
    throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiHttpError(422, "VALIDATION_ERROR", "Provide a valid name for the duplicated role.", {
      name: parsed.error.issues.map(({ message }) => message),
    });
  }
  try {
    const result = await duplicateRole(roleId, parsed.data.name, context.user.id, key);
    return apiSuccessResponse({ role: result.role }, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) {
    if (error instanceof RoleCommandError) {
      if (error.reason === "ROLE_NOT_FOUND") throw new ApiHttpError(404, "NOT_FOUND", "The role was not found.");
      if (error.reason === "ROLE_NAME_CONFLICT") throw new ApiHttpError(409, "ROLE_NAME_ALREADY_EXISTS", "Choose a unique role name.");
      if (error.reason === "IDEMPOTENCY_REUSED") throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was used for a different request.");
      if (error.reason === "PERMISSION_NOT_FOUND") throw new ApiHttpError(422, "INVALID_PERMISSION", "The source role contains unavailable permissions.");
      if (error.reason === "ACTOR_UNAVAILABLE") throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
      throw new ApiHttpError(409, "CONCURRENT_REQUEST", "The role could not be duplicated.");
    }
    throw error;
  }
});
