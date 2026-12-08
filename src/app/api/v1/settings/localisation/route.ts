import { z } from "zod";
import { getLocalisationSettings, LocalisationSettingsError, updateLocalisationSettings } from "@/backend/modules/settings/application/localisation-settings-service";
import { DATE_FORMAT_OPTIONS, NUMBER_FORMAT_OPTIONS } from "@/backend/modules/settings/domain/localisation-formats";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";
const idempotencyKeyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const updateSchema = z.object({
  version: z.number().int().min(1),
  dateFormat: z.enum(DATE_FORMAT_OPTIONS),
  numberFormat: z.enum(NUMBER_FORMAT_OPTIONS),
}).strict();

export const GET = withPermissionApi("settings.manage", async (_request, context) => {
  const localisation = await getLocalisationSettings();
  if (!localisation) throw new ApiHttpError(404, "SETTINGS_NOT_FOUND", "Business settings have not been initialized.");
  return apiSuccessResponse({ localisation }, context.requestId);
});

export const PATCH = withPermissionApi("settings.manage", async (request, context) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  }
  const key = request.headers.get("Idempotency-Key");
  if (!key || !idempotencyKeyPattern.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  let body: unknown;
  try { body = JSON.parse(await readUtf8Body(request, 8 * 1024)); }
  catch (error) {
    if (error instanceof ApiHttpError) throw error;
    throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON.");
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0]?.toString() ?? "_request";
      (fields[field] ??= []).push(issue.message);
    }
    throw new ApiHttpError(422, "VALIDATION_ERROR", "Choose a supported date and number format.", fields);
  }
  try {
    const result = await updateLocalisationSettings(parsed.data, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) {
    if (error instanceof LocalisationSettingsError) {
      if (error.reason === "SETTINGS_NOT_FOUND") throw new ApiHttpError(404, "SETTINGS_NOT_FOUND", "Business settings have not been initialized.");
      if (error.reason === "VERSION_CONFLICT") throw new ApiHttpError(409, "VERSION_CONFLICT", "Localisation settings changed. Reload before saving.");
      if (error.reason === "IDEMPOTENCY_REUSED") throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
      if (error.reason === "ACTOR_UNAVAILABLE") throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
      throw new ApiHttpError(409, "CONCURRENT_REQUEST", "Localisation settings could not be saved due to a concurrent request.");
    }
    throw error;
  }
});
