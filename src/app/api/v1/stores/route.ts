import { z } from "zod";
import { createStore, StoreCreationError } from "@/backend/modules/settings/application/store-command-service";
import { listVisibleStores } from "@/backend/modules/settings/application/store-query-service";
import { withAuthenticatedApi, withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { readUtf8Body } from "@/backend/shared/transport/request-body";

export const runtime = "nodejs";

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().min(1).max(30).transform((value) => value.toUpperCase()),
  type: z.enum(["store", "warehouse"]),
  address: z.string().trim().max(10_000).optional(),
  phone: z.string().trim().max(30).optional(),
  status: z.enum(["active", "inactive"]).default("active"),
}).strict();
const idempotencyKeyPattern = /^[A-Za-z0-9._:-]{8,100}$/;

export const GET = withAuthenticatedApi(async (_request, context) => {
  const stores = await listVisibleStores(context.user);
  return apiSuccessResponse(stores, context.requestId);
});

export const POST = withPermissionApi("settings.manage", async (request, context) => {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ApiHttpError(400, "UNSUPPORTED_MEDIA_TYPE", "Send the request as JSON.");
  }
  const key = request.headers.get("Idempotency-Key");
  if (!key || !idempotencyKeyPattern.test(key)) {
    throw new ApiHttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send a valid Idempotency-Key header.");
  }

  let body: unknown;
  try {
    body = JSON.parse(await readUtf8Body(request, 16 * 1024));
  } catch (error) {
    if (error instanceof ApiHttpError) throw error;
    throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON.");
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0]?.toString() ?? "_request";
      (fields[field] ??= []).push(issue.message);
    }
    throw new ApiHttpError(422, "VALIDATION_ERROR", "Check the submitted fields.", fields);
  }

  let result: Awaited<ReturnType<typeof createStore>>;
  try {
    result = await createStore({
      ...parsed.data,
      address: parsed.data.address || undefined,
      phone: parsed.data.phone || undefined,
    }, context.user.id, key);
  } catch (error) {
    if (error instanceof StoreCreationError) {
      if (error.reason === "IDEMPOTENCY_REUSED") {
        throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
      }
      if (error.reason === "DUPLICATE_CODE") {
        throw new ApiHttpError(409, "STORE_CODE_ALREADY_EXISTS", "Choose a unique store code.", {
          code: "This store code is already in use.",
        });
      }
      if (error.reason === "NO_ACTIVE_STORE") {
        throw new ApiHttpError(409, "ACTIVE_STORE_REQUIRED", "At least one store must remain active.");
      }
      if (error.reason === "ACTOR_UNAVAILABLE") {
        throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
      }
    }
    throw error;
  }

  return apiSuccessResponse({ store: result.store }, context.requestId, { replayed: result.replayed }, result.status);
});
