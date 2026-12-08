import { getSessionUser, revokeSession } from "@/backend/modules/access-control/application/auth-service";
import {
  assertSameOrigin,
  expiredSessionCookie,
  readSessionCookie,
} from "@/backend/modules/access-control/transport/session-cookie";
import { ApiHttpError, apiSuccessResponse, withApiErrors } from "@/backend/shared/transport/api-handler";

export const runtime = "nodejs";

export const POST = withApiErrors(async (request, requestId) => {
  assertSameOrigin(request);
  const token = readSessionCookie(request);
  const user = await getSessionUser(token);
  if (!user) throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");

  await revokeSession(token);
  const response = apiSuccessResponse({ signedOut: true }, requestId);
  response.headers.append("Set-Cookie", expiredSessionCookie());
  response.headers.set("Cache-Control", "no-store");
  return response;
});
