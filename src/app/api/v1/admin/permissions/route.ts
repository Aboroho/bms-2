import { listPermissions } from "@/backend/modules/access-control/application/role-query-service";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { apiSuccessResponse } from "@/backend/shared/transport/api-handler";

export const runtime = "nodejs";

export const GET = withPermissionApi("roles.manage", async (_request, context) => {
  const permissions = await listPermissions();
  return apiSuccessResponse(permissions, context.requestId);
});
