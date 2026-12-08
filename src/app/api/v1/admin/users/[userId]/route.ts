import { z } from "zod";
import { updateUser, UserAdminCommandError, type UpdateUserCommand } from "@/backend/modules/access-control/application/user-admin-command-service";
import { getUserDetail } from "@/backend/modules/access-control/application/user-query-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";
const idempotencyKeyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const updateSchema = z.object({
  version: z.number().int().min(1),
  name: z.string().trim().min(1).max(160),
  emailOrUsername: z.string().trim().min(3).max(190),
  phone: z.string().trim().max(30).optional(),
  roleId: z.string().length(26),
  assignedStoreIds: z.array(z.string().length(26)).min(1).max(30),
  primaryStoreId: z.string().length(26),
  status: z.enum(["active", "inactive"]),
}).strict().superRefine((data, context) => {
  if (data.emailOrUsername.includes("@")) {
    if (!z.string().email().max(190).safeParse(data.emailOrUsername).success) {
      context.addIssue({ code: "custom", path: ["emailOrUsername"], message: "Enter a valid email address or username." });
    }
  } else if (data.emailOrUsername.length > 100) {
    context.addIssue({ code: "custom", path: ["emailOrUsername"], message: "Usernames must not exceed 100 characters." });
  }
  if (new Set(data.assignedStoreIds).size !== data.assignedStoreIds.length) {
    context.addIssue({ code: "custom", path: ["assignedStoreIds"], message: "Store assignments must be unique." });
  }
  if (!data.assignedStoreIds.includes(data.primaryStoreId)) {
    context.addIssue({ code: "custom", path: ["primaryStoreId"], message: "Primary store must be assigned to this user." });
  }
});

function userIdFromRequest(request: Request): string {
  const segment = new URL(request.url).pathname.split("/").at(-1) ?? "";
  try { return decodeURIComponent(segment); }
  catch { throw new ApiHttpError(404, "NOT_FOUND", "The user was not found."); }
}

export const GET = withPermissionApi("users.manage", async (request, context) => {
  const userId = userIdFromRequest(request);
  if (userId.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The user was not found.");
  const user = await getUserDetail(userId);
  if (!user) throw new ApiHttpError(404, "NOT_FOUND", "The user was not found.");
  return apiSuccessResponse({ user }, context.requestId);
});

export const PATCH = withPermissionApi("users.manage", async (request, context) => {
  assertSameOrigin(request);
  const userId = userIdFromRequest(request);
  if (userId.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The user was not found.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  }
  const key = request.headers.get("Idempotency-Key");
  if (!key || !idempotencyKeyPattern.test(key)) {
    throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  }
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
  const identifier = parsed.data.emailOrUsername;
  const identity: Pick<UpdateUserCommand, "email" | "username"> = identifier.includes("@")
    ? { email: identifier.toLowerCase() }
    : { username: identifier };
  try {
    const result = await updateUser(userId, {
      version: parsed.data.version,
      name: parsed.data.name,
      ...identity,
      phone: parsed.data.phone || undefined,
      rolePublicId: parsed.data.roleId,
      assignedStorePublicIds: parsed.data.assignedStoreIds,
      primaryStorePublicId: parsed.data.primaryStoreId,
      status: parsed.data.status,
    }, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) {
    if (error instanceof UserAdminCommandError) {
      if (error.reason === "USER_NOT_FOUND" || error.reason === "ROLE_NOT_FOUND" || error.reason === "STORE_NOT_FOUND") {
        throw new ApiHttpError(404, "NOT_FOUND", "The user or one of its referenced records was not found.");
      }
      if (error.reason === "PRIMARY_STORE_NOT_ASSIGNED") {
        throw new ApiHttpError(422, "VALIDATION_ERROR", "The primary store must be one of the assigned stores.");
      }
      if (error.reason === "IDEMPOTENCY_REUSED") {
        throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
      }
      if (error.reason === "IDENTIFIER_CONFLICT") {
        throw new ApiHttpError(409, "IDENTIFIER_ALREADY_EXISTS", "That email or username is already in use.");
      }
      if (error.reason === "VERSION_CONFLICT") {
        throw new ApiHttpError(409, "VERSION_CONFLICT", "This user changed. Reload before saving.");
      }
      if (error.reason === "SELF_ROLE_CHANGE") {
        throw new ApiHttpError(409, "SELF_ROLE_CHANGE_NOT_ALLOWED", "You cannot change your own role.");
      }
      if (error.reason === "LAST_ACTIVE_ADMIN") {
        throw new ApiHttpError(409, "LAST_ACTIVE_ADMIN", "At least one active Administrator must remain.");
      }
      if (error.reason === "ACTOR_UNAVAILABLE") throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
      throw new ApiHttpError(409, "CONCURRENT_REQUEST", "The user could not be updated because of a concurrent change.");
    }
    throw error;
  }
});
