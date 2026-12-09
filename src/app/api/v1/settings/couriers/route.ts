import { createCourierProvider, listCourierProviders } from "@/backend/modules/couriers/application/courier-settings-service";
import { courierSettingsSchema, courierSuccess, invalidCourierPayload, readCourierJson, requireCourierIdempotencyKey, throwCourierSettingsError } from "@/backend/modules/couriers/transport/courier-settings-api";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { apiSuccessResponse } from "@/backend/shared/transport/api-handler";

export const runtime = "nodejs";
export const GET = withPermissionApi("settings.manage", async (_request, context) => courierSuccess(await listCourierProviders(), context.requestId));
export const POST = withPermissionApi("settings.manage", async (request, context) => {
  assertSameOrigin(request);
  const key = requireCourierIdempotencyKey(request), parsed = courierSettingsSchema.strict().safeParse(await readCourierJson(request));
  if (!parsed.success) invalidCourierPayload(parsed.error);
  try {
    const result = await createCourierProvider(parsed.data, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) { throwCourierSettingsError(error); }
});
