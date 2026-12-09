import { getActivity } from "@/backend/modules/activity/application/activity-query-service";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";

export const runtime = "nodejs";
export const GET = withPermissionApi("activity.view", async (request, context) => {
  const activityId = decodeURIComponent(new URL(request.url).pathname.split("/").at(-1) ?? "");
  const activity = await getActivity(activityId);
  if (!activity) throw new ApiHttpError(404, "ACTIVITY_NOT_FOUND", "Activity record was not found.");
  return apiSuccessResponse({ activity }, context.requestId);
});
