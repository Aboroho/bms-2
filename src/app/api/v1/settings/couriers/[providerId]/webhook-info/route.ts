import { getCourierWebhookInfo } from "@/backend/modules/couriers/application/courier-settings-service";
import { throwCourierSettingsError } from "@/backend/modules/couriers/transport/courier-settings-api";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { apiSuccessResponse } from "@/backend/shared/transport/api-handler";

export const runtime = "nodejs";
export const GET = withPermissionApi("settings.manage", async (request, context) => {
  const providerId = decodeURIComponent(new URL(request.url).pathname.split("/").at(-2) ?? "");
  try { return apiSuccessResponse(await getCourierWebhookInfo(providerId, request.url), context.requestId); }
  catch (error) { throwCourierSettingsError(error); }
});
