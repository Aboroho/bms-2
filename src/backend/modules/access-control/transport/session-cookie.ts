import { ApiHttpError } from "@/backend/shared/transport/api-handler";

const SESSION_COOKIE_NAME = "bms_session";

export function readSessionCookie(request: Request): string | undefined {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return undefined;
  const cookie = cookieHeader.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`));
  return cookie?.slice(SESSION_COOKIE_NAME.length + 1) || undefined;
}

export function sessionCookie(token: string, maxAgeSeconds: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export function expiredSessionCookie(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

/** Reject cross-origin browser writes; API mutations must be same-origin. */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  let expectedOrigin: string;
  try {
    expectedOrigin = new URL(request.url).origin;
  } catch {
    throw new ApiHttpError(400, "INVALID_REQUEST", "The request origin could not be verified.");
  }
  if (!origin || origin !== expectedOrigin) {
    throw new ApiHttpError(403, "CSRF_ORIGIN_MISMATCH", "Cross-origin requests are not allowed.");
  }
}
