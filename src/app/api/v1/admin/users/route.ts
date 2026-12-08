import { z } from "zod";
import { createUser, UserCreationError, type CreateUserCommand } from "@/backend/modules/access-control/application/user-command-service";
import { listUsers } from "@/backend/modules/access-control/application/user-query-service";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { parseUserListQuery } from "@/backend/shared/transport/user-list-query";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";

const createSchema = z.object({
  name: z.string().trim().min(1).max(160),
  emailOrUsername: z.string().trim().min(3).max(190),
  phone: z.string().trim().max(30).optional(),
  roleId: z.string().length(26),
  assignedStoreIds: z.array(z.string().length(26)).min(1).max(30),
  primaryStoreId: z.string().length(26),
  employeeId: z.string().length(26).optional(),
  status: z.enum(["active", "inactive"]).default("active"),
  temporaryPassword: z.string().min(12).max(1024),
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
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,100}$/;

export const GET = withPermissionApi("users.manage", async (request, context) => {
  const result = await listUsers(parseUserListQuery(request));
  return apiSuccessResponse(result.data, context.requestId, result.meta);
});

export const POST = withPermissionApi("users.manage", async (request, context) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  }
  const idempotencyKey = request.headers.get("Idempotency-Key");
  if (!idempotencyKey || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
    throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  }

  let body: unknown;
  try {
    body = JSON.parse(await readUtf8Body(request, 24 * 1024));
  } catch (error) {
    if (error instanceof ApiHttpError) throw error;
    throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON.");
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString() ?? "_request";
      (fields[key] ??= []).push(issue.message);
    }
    throw new ApiHttpError(422, "VALIDATION_ERROR", "Check the submitted fields.", fields);
  }

  const identifier = parsed.data.emailOrUsername;
  const identity: Pick<CreateUserCommand, "email" | "username"> = identifier.includes("@")
    ? { email: identifier.toLowerCase() }
    : { username: identifier };
  let result: Awaited<ReturnType<typeof createUser>>;
  try {
    result = await createUser({
      name: parsed.data.name,
      ...identity,
      phone: parsed.data.phone || undefined,
      rolePublicId: parsed.data.roleId,
      assignedStorePublicIds: parsed.data.assignedStoreIds,
      primaryStorePublicId: parsed.data.primaryStoreId,
      employeePublicId: parsed.data.employeeId,
      status: parsed.data.status,
      temporaryPassword: parsed.data.temporaryPassword,
    }, context.user.id, idempotencyKey);
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw new ApiHttpError(422, "VALIDATION_ERROR", "Enter a valid email address or username.", {
        emailOrUsername: error.issues.map(({ message }) => message),
      });
    }
    if (error instanceof UserCreationError) {
      if (error.reason === "ROLE_NOT_FOUND" || error.reason === "STORE_NOT_FOUND") {
        throw new ApiHttpError(404, "NOT_FOUND", "A referenced role, store, or employee was not found.");
      }
      if (error.reason === "IDEMPOTENCY_REUSED") {
        throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
      }
      if (error.reason === "PRIMARY_STORE_NOT_ASSIGNED") {
        throw new ApiHttpError(422, "VALIDATION_ERROR", "The primary store must be one of the assigned stores.", {
          primaryStoreId: "Choose one of the assigned stores.",
        });
      }
      if (error.reason === "EMPLOYEE_UNAVAILABLE") {
        throw new ApiHttpError(409, "EMPLOYEE_ALREADY_LINKED", "The employee is already linked to a user or unavailable.");
      }
      if (error.reason === "IDENTIFIER_CONFLICT") {
        throw new ApiHttpError(409, "IDENTIFIER_ALREADY_EXISTS", "That email or username is already in use.", {
          emailOrUsername: "Choose a unique email or username.",
        });
      }
      if (error.reason === "ACTOR_UNAVAILABLE") {
        throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
      }
      throw new ApiHttpError(409, "CONCURRENT_REQUEST", "The user could not be created because a concurrent request changed the data.");
    }
    throw error;
  }

  return apiSuccessResponse({ user: result.user }, context.requestId, { replayed: result.replayed }, result.status);
});
