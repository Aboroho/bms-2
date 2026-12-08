import { z } from "zod";
import {
  changePassword,
  PasswordChangeError,
} from "@/backend/modules/access-control/application/auth-service";
import { assertSameOrigin, readSessionCookie } from "@/backend/modules/access-control/transport/session-cookie";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { withAuthenticatedApi } from "@/backend/shared/transport/authenticated-api";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";
const schema = z.object({
  currentPassword: z.string().min(1).max(1024),
  newPassword: z.string().min(12).max(1024),
}).strict();

export const POST = withAuthenticatedApi(async (request, context) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  }

  let body: unknown;
  try {
    body = JSON.parse(await readUtf8Body(request, 16 * 1024));
  } catch (error) {
    if (error instanceof ApiHttpError) throw error;
    throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString() ?? "_request";
      (fields[key] ??= []).push(issue.message);
    }
    throw new ApiHttpError(422, "VALIDATION_ERROR", "Check the submitted fields.", fields);
  }

  const sessionToken = readSessionCookie(request);
  if (!sessionToken) throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
  try {
    await changePassword(context.user.id, parsed.data.currentPassword, parsed.data.newPassword, sessionToken);
  } catch (error) {
    if (error instanceof PasswordChangeError) {
      if (error.reason === "INVALID_CURRENT_PASSWORD") {
        throw new ApiHttpError(422, "INVALID_CURRENT_PASSWORD", "The current password is incorrect.", {
          currentPassword: "The current password is incorrect.",
        });
      }
      if (error.reason === "PASSWORD_UNCHANGED") {
        throw new ApiHttpError(422, "PASSWORD_UNCHANGED", "Choose a password different from the current one.", {
          newPassword: "Choose a different password.",
        });
      }
      if (error.reason === "CONCURRENT_UPDATE") {
        throw new ApiHttpError(409, "VERSION_CONFLICT", "Your account changed. Sign in again and retry.");
      }
      throw new ApiHttpError(401, "UNAUTHENTICATED", "The account is no longer active.");
    }
    throw error;
  }

  const response = apiSuccessResponse({ passwordChanged: true }, context.requestId);
  response.headers.set("Cache-Control", "no-store");
  return response;
}, { allowPasswordChangeRequired: true });
