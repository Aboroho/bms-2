import { z } from "zod";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
import { CourierSettingsError } from "@/backend/modules/couriers/application/courier-settings-service";

const sensitiveKey = /(secret|token|password|credential|api.?key)/i;
const settings = z.record(z.string(), z.union([z.string().max(500), z.number().finite(), z.boolean(), z.null()])).refine(value => Object.keys(value).every(key => !sensitiveKey.test(key)), "Store sensitive values in credentials, not settings.");
export const courierSettingsSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[a-z][a-z0-9_-]+$/),
  name: z.string().trim().min(1).max(100),
  status: z.enum(["active", "inactive"]),
  settings,
  credentials: z.record(z.string().min(1).max(80), z.string().min(1).max(4000)).optional(),
  clearCredentials: z.boolean().optional(),
});

export async function readCourierJson(request: Request, maxBytes = 16 * 1024): Promise<unknown> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  try { return JSON.parse(await readUtf8Body(request, maxBytes)); }
  catch (error) { if (error instanceof ApiHttpError) throw error; throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON."); }
}
export function requireCourierIdempotencyKey(request: Request) {
  const key = request.headers.get("Idempotency-Key");
  if (!key || !/^[A-Za-z0-9._:-]{8,100}$/.test(key)) throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  return key;
}
export function throwCourierSettingsError(error: unknown): never {
  if (!(error instanceof CourierSettingsError)) throw error;
  const mapping: Record<CourierSettingsError["reason"], [number, string, string]> = {
    INVALID_CODE: [422, "INVALID_PROVIDER_CODE", "Provider code must use lowercase letters, numbers, underscores, or hyphens."],
    DUPLICATE_CODE: [409, "DUPLICATE_PROVIDER_CODE", "A provider with this code already exists."],
    NOT_FOUND: [404, "PROVIDER_NOT_FOUND", "Courier provider was not found."],
    VERSION_CONFLICT: [409, "VERSION_CONFLICT", "Courier settings changed. Reload before saving."],
    IDEMPOTENCY_REUSED: [409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request."],
    CONCURRENT_REQUEST: [409, "CONCURRENT_REQUEST", "The provider configuration changed concurrently."],
    CREDENTIAL_KEY_MISSING: [503, "CREDENTIAL_ENCRYPTION_UNAVAILABLE", "Courier credentials cannot be saved until encryption is configured."],
  };
  const [status, code, message] = mapping[error.reason]; throw new ApiHttpError(status, code, message);
}
export function invalidCourierPayload(error: { issues: Array<{ path: PropertyKey[]; message: string }> }): never {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) { const name = issue.path[0]?.toString() ?? "_request"; (fields[name] ??= []).push(issue.message); }
  throw new ApiHttpError(422, "VALIDATION_ERROR", "Check the submitted fields.", fields);
}
export function courierSuccess(value: unknown, requestId: string) { return apiSuccessResponse(value, requestId); }
