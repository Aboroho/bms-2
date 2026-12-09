import { createHash } from 'node:crypto';

export const LOGIN_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const IDENTIFIER_ATTEMPT_LIMIT = 5;
export const ADDRESS_ATTEMPT_LIMIT = 30;

export function loginLimitKey(scope: 'identifier' | 'address', rawValue: string): string {
  return createHash('sha256').update(`${scope}:${rawValue.trim().toLowerCase()}`).digest('hex');
}

export function clientAddress(request: Request): string {
  const explicit = request.headers.get('x-real-ip')?.trim();
  if (explicit) return explicit.slice(0, 100);
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return (forwarded || 'unknown').slice(0, 100);
}

export function isRateLimited(row: { attempts: number; windowStartedAt: Date; blockedUntil: Date | null } | undefined, now: Date, limit: number): boolean {
  return Boolean(row && row.windowStartedAt.getTime() > now.getTime() - LOGIN_LIMIT_WINDOW_MS && row.attempts >= limit && row.blockedUntil && row.blockedUntil > now);
}
