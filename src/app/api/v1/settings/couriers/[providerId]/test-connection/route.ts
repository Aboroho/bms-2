import { testCourierConnection } from "@/backend/modules/couriers/application/courier-settings-service";
import { throwCourierSettingsError } from "@/backend/modules/couriers/transport/courier-settings-api";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { apiSuccessResponse } from "@/backend/shared/transport/api-handler";

export const runtime = "nodejs";
export const POST = withPermissionApi("settings.manage", async (request, context) => {
  assertSameOrigin(request);
  const providerId = decodeURIComponent(new URL(request.url).pathname.split("/").at(-2) ?? "");
  try { return apiSuccessResponse(await testCourierConnection(providerId), context.requestId); }
  catch (error) { throwCourierSettingsError(error); }
});
