import type { ApiFailure, ApiSuccess } from "@/shared/contracts/api";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string | string[]>;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(status: number, body: ApiFailure["error"]) {
    super(body.message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = body.code;
    this.fields = body.fields;
    this.details = body.details;
    this.requestId = body.requestId;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  idempotencyKey?: string;
}

/** The only browser-side transport entry point for the versioned HTTP API. */
export async function apiRequest<T>(path: `/api/v1/${string}`, options: ApiRequestOptions = {}): Promise<ApiSuccess<T>> {
  const { body, idempotencyKey, headers: suppliedHeaders, ...requestOptions } = options;
  const method = (requestOptions.method ?? (body === undefined ? "GET" : "POST")).toUpperCase();
  const headers = new Headers(suppliedHeaders);
  headers.set("Accept", "application/json");

  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);

  let response: Response;
  try {
    response = await fetch(path, {
      ...requestOptions,
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    throw new ApiClientError(0, {
      code: "NETWORK_ERROR",
      message: "Unable to reach the server. Check your connection and try again.",
    });
  }

  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const failure = isApiFailure(payload)
      ? payload.error
      : { code: "UNEXPECTED_RESPONSE", message: "The server returned an unexpected response." };
    throw new ApiClientError(response.status, failure);
  }

  if (!isApiSuccess<T>(payload)) {
    throw new ApiClientError(response.status, {
      code: "UNEXPECTED_RESPONSE",
      message: "The server returned an unexpected response.",
    });
  }
  return payload;
}

function isApiFailure(value: unknown): value is ApiFailure {
  if (typeof value !== "object" || value === null || !("error" in value)) return false;
  const error = value.error;
  return typeof error === "object" && error !== null && "code" in error && "message" in error &&
    typeof error.code === "string" && typeof error.message === "string";
}

function isApiSuccess<T>(value: unknown): value is ApiSuccess<T> {
  return typeof value === "object" && value !== null && "data" in value;
}
