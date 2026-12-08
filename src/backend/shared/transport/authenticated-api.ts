import { getSessionUser, type AuthenticatedUser } from "@/backend/modules/access-control/application/auth-service";
import { readSessionCookie } from "@/backend/modules/access-control/transport/session-cookie";
import { ApiHttpError, withApiErrors } from "./api-handler";
import { requirePermission } from "./authorization";

export interface AuthenticatedRequestContext {
  user: AuthenticatedUser;
  requestId: string;
}

type AuthenticatedHandler = (request: Request, context: AuthenticatedRequestContext) => Promise<Response>;

/** Require a live database session before dispatching a protected route. */
export function withAuthenticatedApi(
  handler: AuthenticatedHandler,
  options: { allowPasswordChangeRequired?: boolean } = {},
): (request: Request) => Promise<Response> {
  return withApiErrors(async (request, requestId) => {
    const user = await getSessionUser(readSessionCookie(request));
    if (!user) throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
    if (user.mustChangePassword && !options.allowPasswordChangeRequired) {
      throw new ApiHttpError(403, "PASSWORD_CHANGE_REQUIRED", "Change your temporary password before continuing.");
    }
    return handler(request, { user, requestId });
  });
}

export function withPermissionApi(
  permission: string,
  handler: AuthenticatedHandler,
): (request: Request) => Promise<Response> {
  return withAuthenticatedApi(async (request, context) => {
    requirePermission(context.user, permission);
    return handler(request, context);
  });
}

export { requireInventoryStoreRead, requirePermission, requireStoreAccess } from "./authorization";
