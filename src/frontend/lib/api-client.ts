export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string, public fields?: unknown, public details?: unknown) { super(message); this.name = "ApiError"; }
}
type Envelope<T> = { data: T; meta?: Record<string, unknown> };
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (["POST", "PUT", "PATCH", "DELETE"].includes((init.method ?? "GET").toUpperCase()) && !headers.has("idempotency-key")) headers.set("idempotency-key", crypto.randomUUID());
  let response: Response;
  try { response = await fetch(path, { ...init, headers, credentials: "same-origin", cache: "no-store" }); }
  catch { throw new ApiError("Network connection failed. Check your connection and try again.", 0, "NETWORK_ERROR"); }
  const payload = await response.json().catch(() => null) as { data?: T; error?: { message?: string; code?: string; fields?: unknown; details?: unknown } } | null;
  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) window.location.replace(new URL("/login", window.location.origin).toString());
    throw new ApiError(payload?.error?.message ?? "The request could not be completed.", response.status, payload?.error?.code, payload?.error?.fields, payload?.error?.details);
  }
  return (payload as Envelope<T>).data;
}
export const get = <T>(path: string) => apiRequest<T>(path);
export const post = <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "POST", body: JSON.stringify(body ?? {}) });
