import { z } from "zod";
import { deleteRole, RoleCommandError, updateRole } from "@/backend/modules/access-control/application/role-command-service";
import { getRoleDetail } from "@/backend/modules/access-control/application/role-query-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";
const idempotencyKeyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const updateSchema = z.object({
  version: z.number().int().min(1),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(255).optional(),
  permissionCodes: z.array(z.string().min(1).max(120)).max(100),
}).strict().superRefine((value, context) => {
  if (new Set(value.permissionCodes).size !== value.permissionCodes.length) {
    context.addIssue({ code: "custom", path: ["permissionCodes"], message: "Permission codes must be unique." });
  }
});

function roleIdFromRequest(request: Request): string {
  const segment = new URL(request.url).pathname.split("/").at(-1) ?? "";
  try { return decodeURIComponent(segment); }
  catch { throw new ApiHttpError(400, "INVALID_ID", "The role identifier is invalid."); }
}

export const GET = withPermissionApi("roles.manage", async (request, context) => {
  const roleId = roleIdFromRequest(request);
  if (roleId.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The role was not found.");
  const role = await getRoleDetail(roleId);
  if (!role) throw new ApiHttpError(404, "NOT_FOUND", "The role was not found.");
  return apiSuccessResponse({ role }, context.requestId);
});

export const PATCH = withPermissionApi("roles.manage", async (request, context) => {
  assertSameOrigin(request);
  const roleId = roleIdFromRequest(request);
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
    body = JSON.parse(await readUtf8Body(request, 16 * 1024));
  } catch (error) {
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
    const result = await updateRole(roleId, parsed.data, context.user.id, key);
    return apiSuccessResponse({ role: result.role }, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) {
    if (error instanceof RoleCommandError) {
      if (error.reason === "IDEMPOTENCY_REUSED") {
        throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
      }
      if (error.reason === "ROLE_NOT_FOUND") throw new ApiHttpError(404, "NOT_FOUND", "The role was not found.");
      if (error.reason === "ROLE_FIXED") throw new ApiHttpError(409, "SYSTEM_ROLE_FIXED", "The Administrator role cannot be edited.");
      if (error.reason === "VERSION_CONFLICT") throw new ApiHttpError(409, "VERSION_CONFLICT", "This role changed. Reload it before saving.");
      if (error.reason === "PERMISSION_NOT_FOUND") {
        throw new ApiHttpError(422, "INVALID_PERMISSION", "One or more permissions are not available.");
      }
      if (error.reason === "ROLE_NAME_CONFLICT") {
        throw new ApiHttpError(409, "ROLE_NAME_ALREADY_EXISTS", "Choose a unique role name.");
      }
      if (error.reason === "ACTOR_UNAVAILABLE") throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
      throw new ApiHttpError(409, "CONCURRENT_REQUEST", "The role could not be updated due to a concurrent change.");
    }
    throw error;
  }
});

export const DELETE = withPermissionApi("roles.manage", async (request, context) => {
  assertSameOrigin(request);
  const roleId = roleIdFromRequest(request);
  if (roleId.length !== 26) throw new ApiHttpError(404, "NOT_FOUND", "The role was not found.");
  const key = request.headers.get("Idempotency-Key");
  if (!key || !idempotencyKeyPattern.test(key)) {
    throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  }
  try {
    const result = await deleteRole(roleId, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) {
    if (error instanceof RoleCommandError) {
      if (error.reason === "IDEMPOTENCY_REUSED") {
        throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
      }
      if (error.reason === "ROLE_NOT_FOUND") throw new ApiHttpError(404, "NOT_FOUND", "The role was not found.");
      if (error.reason === "ROLE_FIXED") throw new ApiHttpError(409, "SYSTEM_ROLE_FIXED", "The Administrator role cannot be deleted.");
      if (error.reason === "ROLE_ASSIGNED") throw new ApiHttpError(409, "ROLE_IN_USE", "A role with assigned users cannot be deleted.");
      if (error.reason === "ACTOR_UNAVAILABLE") throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
      throw new ApiHttpError(409, "CONCURRENT_REQUEST", "The role could not be deleted due to a concurrent change.");
    }
    throw error;
  }
});
