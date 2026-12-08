import { getSessionUser } from "@/backend/modules/access-control/application/auth-service";
import { readSessionCookie } from "@/backend/modules/access-control/transport/session-cookie";
import { ApiHttpError, apiSuccessResponse, withApiErrors } from "@/backend/shared/transport/api-handler";

export const runtime = "nodejs";

export const GET = withApiErrors(async (request, requestId) => {
  const user = await getSessionUser(readSessionCookie(request));
  if (!user) throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");

  const response = apiSuccessResponse({ user }, requestId);
  response.headers.set("Cache-Control", "no-store");
  return response;
});
