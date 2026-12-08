import { z } from "zod";
import { AuthenticationError, loginUser } from "@/backend/modules/access-control/application/auth-service";
import { assertSameOrigin, sessionCookie } from "@/backend/modules/access-control/transport/session-cookie";
import { ApiHttpError, apiSuccessResponse, withApiErrors } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";

const loginSchema = z.object({
  usernameOrEmail: z.string().trim().min(1).max(190),
  password: z.string().min(1).max(1024),
}).strict();
const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;
const MAX_REQUEST_BYTES = 16 * 1024;

export const POST = withApiErrors(async (request, requestId) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  }

  const rawBody = await readUtf8Body(request, MAX_REQUEST_BYTES);

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON.");
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString() ?? "_request";
      (fields[key] ??= []).push(issue.message);
    }
    throw new ApiHttpError(422, "VALIDATION_ERROR", "Check the submitted fields.", fields);
  }

  let result: Awaited<ReturnType<typeof loginUser>>;
  try {
    result = await loginUser(parsed.data.usernameOrEmail, parsed.data.password);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      throw new ApiHttpError(401, "INVALID_CREDENTIALS", "The supplied credentials are invalid.");
    }
    throw error;
  }

  const response = apiSuccessResponse({ user: result.user }, requestId);
  response.headers.append("Set-Cookie", sessionCookie(result.sessionToken, SESSION_MAX_AGE_SECONDS));
  response.headers.set("Cache-Control", "no-store");
  return response;
});
