import { z } from "zod";
import { BusinessSettingsError, getBusinessSettings, updateBusinessSettings } from "@/backend/modules/settings/application/business-settings-service";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";
const idempotencyKeyPattern = /^[A-Za-z0-9._:-]{8,100}$/;
const updateSchema = z.object({
  version: z.number().int().min(1),
  businessName: z.string().trim().min(1).max(160),
  legalName: z.string().trim().max(180).nullable(),
  phone: z.string().trim().max(30).nullable(),
  email: z.string().trim().email().max(190).nullable(),
  address: z.string().trim().max(10_000).nullable(),
  logoMediaId: z.string().length(26).nullable(),
}).strict();

export const GET = withPermissionApi("settings.manage", async (_request, context) => {
  const business = await getBusinessSettings();
  if (!business) throw new ApiHttpError(404, "SETTINGS_NOT_FOUND", "Business settings have not been initialized.");
  return apiSuccessResponse({ business }, context.requestId);
});

export const PATCH = withPermissionApi("settings.manage", async (request, context) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  }
  const key = request.headers.get("Idempotency-Key");
  if (!key || !idempotencyKeyPattern.test(key)) {
    throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  }
  let body: unknown;
  try { body = JSON.parse(await readUtf8Body(request, 16 * 1024)); }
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
    throw new ApiHttpError(422, "VALIDATION_ERROR", "Check the submitted fields.", fields);
  }
  try {
    const result = await updateBusinessSettings(parsed.data, context.user.id, key);
    return apiSuccessResponse(result.data, context.requestId, { replayed: result.replayed }, result.status);
  } catch (error) {
    if (error instanceof BusinessSettingsError) {
      if (error.reason === "SETTINGS_NOT_FOUND") {
        throw new ApiHttpError(404, "SETTINGS_NOT_FOUND", "Business settings have not been initialized.");
      }
      if (error.reason === "LOGO_NOT_FOUND") {
        throw new ApiHttpError(422, "INVALID_LOGO", "Choose an uploaded logo file.", { logoMediaId: "The logo file was not found." });
      }
      if (error.reason === "VERSION_CONFLICT") {
        throw new ApiHttpError(409, "VERSION_CONFLICT", "Business settings changed. Reload before saving.");
      }
      if (error.reason === "IDEMPOTENCY_REUSED") {
        throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
      }
      if (error.reason === "ACTOR_UNAVAILABLE") throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
      throw new ApiHttpError(409, "CONCURRENT_REQUEST", "Business settings could not be saved due to a concurrent request.");
    }
    throw error;
  }
});
