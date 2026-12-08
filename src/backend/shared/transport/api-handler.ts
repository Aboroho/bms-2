import { randomUUID } from "node:crypto";

export interface ApiSuccess<T> {
  data: T;
  meta: { requestId: string } & Record<string, unknown>;
}

export interface ApiFailure {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string | string[]>;
    details?: unknown;
    requestId: string;
  };
}

export class ApiHttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string | string[]>,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiHttpError";
  }
}

export type ApiRouteHandler = (request: Request, requestId: string) => Promise<Response>;
export type WrappedApiRouteHandler = (request: Request) => Promise<Response>;

/** Wraps an API route with stable request IDs and sanitized, contract-shaped errors. */
export function withApiErrors(handler: ApiRouteHandler): WrappedApiRouteHandler {
  return async (request) => {
    const requestId = randomUUID();

    try {
      const response = await handler(request, requestId);
      const headers = new Headers(response.headers);
      headers.set("X-Request-Id", requestId);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch (error) {
      if (error instanceof ApiHttpError) {
        return apiErrorResponse(error, requestId);
      }

      // Do not log exception messages or stacks here: database/driver errors can contain SQL or data.
      console.error("Unhandled API request failure", {
        requestId,
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
      return apiErrorResponse(
        new ApiHttpError(500, "INTERNAL_SERVER_ERROR", "An unexpected server error occurred."),
        requestId,
      );
    }
  };
}

export function apiSuccessResponse<T>(
  data: T,
  requestId: string,
  meta: Record<string, unknown> = {},
  status = 200,
): Response {
  const body: ApiSuccess<T> = { data, meta: { ...meta, requestId } };
  return Response.json(body, { status, headers: { "X-Request-Id": requestId } });
}

export function apiErrorResponse(error: ApiHttpError, requestId: string): Response {
  const body: ApiFailure = {
    error: {
      code: error.code,
      message: error.message,
      ...(error.fields ? { fields: error.fields } : {}),
      ...(error.details === undefined ? {} : { details: error.details }),
      requestId,
    },
  };
  return Response.json(body, { status: error.status, headers: { "X-Request-Id": requestId } });
}
