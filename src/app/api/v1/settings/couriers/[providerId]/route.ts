import { z } from "zod";
import { updateCourierProvider } from "@/backend/modules/couriers/application/courier-settings-service";
import { courierSettingsSchema, invalidCourierPayload, readCourierJson, requireCourierIdempotencyKey, throwCourierSettingsError } from "@/backend/modules/couriers/transport/courier-settings-api";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { apiSuccessResponse } from "@/backend/shared/transport/api-handler";

export const runtime = "nodejs";
const schema = courierSettingsSchema.extend({ version: z.number().int().min(1) }).strict();
export const PATCH = withPermissionApi("settings.manage", async (request, context) => {
  assertSameOrigin(request);
  const providerId = decodeURIComponent(new URL(request.url).pathname.split("/").at(-1) ?? "");
  const key = requireCourierIdempotencyKey(request), parsed = schema.safeParse(await readCourierJson(request));
  if (!parsed.success) invalidCourierPayload(parsed.error);
  try {
    const result = await updateCourierProvider(providerId, parsed.data, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) { throwCourierSettingsError(error); }
});
