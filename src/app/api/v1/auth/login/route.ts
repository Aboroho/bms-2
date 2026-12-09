import { randomUUID } from 'node:crypto';
import { compare } from 'bcryptjs';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { hashToken, newSessionToken } from '@/backend/shared/security/crypto';
import { assertSameOrigin } from '@/backend/modules/access/application/session';
import { ADDRESS_ATTEMPT_LIMIT, clientAddress, IDENTIFIER_ATTEMPT_LIMIT, isRateLimited, loginLimitKey } from '@/backend/modules/access/domain/login-rate-limit';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const loginSchema = z.object({ usernameOrEmail: z.string().trim().min(1).max(190), password: z.string().min(1).max(256) }).strict();
type LimitScope = { key: string; threshold: number };

async function checkLimits(keys: LimitScope[]) {
  const rows = await db.$transaction(async (tx) => {
    await tx.$executeRaw`DELETE FROM auth_login_limits WHERE updated_at < DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 24 HOUR)`;
    const result = [];
    for (const item of [...keys].sort((a, b) => a.key.localeCompare(b.key))) {
      const rows = await tx.$queryRaw<Array<{ attempts: number; window_started_at: Date; blocked_until: Date | null }>>`SELECT attempts, window_started_at, blocked_until FROM auth_login_limits WHERE key_hash = ${item.key}`;
      const row = rows[0]; result.push({ key: item.key, limit: item.threshold, row: row ? { attempts: row.attempts, windowStartedAt: row.window_started_at, blockedUntil: row.blocked_until } : undefined });
    }
    return result;
  });
  const now = new Date();
  const blocked = rows.find((item) => isRateLimited(item.row ?? undefined, now, item.limit));
  if (blocked) {
    const retryAfter = Math.max(1, Math.ceil(((blocked.row?.blockedUntil?.getTime() ?? now.getTime() + 60_000) - now.getTime()) / 1000));
    throw new AppError(429, 'LOGIN_RATE_LIMITED', `Too many failed sign-in attempts. Try again in ${Math.ceil(retryAfter / 60)} minute(s).`, undefined, { retryAfterSeconds: retryAfter });
  }
}

async function recordFailedAttempt(keys: LimitScope[]) {
  const blocked = await db.$transaction(async (tx) => {
    const now = new Date(); const result: string[] = [];
    for (const item of [...keys].sort((a, b) => a.key.localeCompare(b.key))) {
      await tx.$executeRaw`INSERT INTO auth_login_limits (key_hash, attempts, window_started_at, blocked_until, updated_at) VALUES (${item.key}, 1, CURRENT_TIMESTAMP(3), IF(1 >= ${item.threshold}, DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL 15 MINUTE), NULL), CURRENT_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE attempts = IF(window_started_at <= DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 15 MINUTE), 1, attempts + 1), window_started_at = IF(window_started_at <= DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 15 MINUTE), CURRENT_TIMESTAMP(3), window_started_at), blocked_until = IF(attempts >= ${item.threshold}, DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL 15 MINUTE), NULL), updated_at = CURRENT_TIMESTAMP(3)`;
      const rows = await tx.$queryRaw<Array<{ attempts: number; window_started_at: Date; blocked_until: Date | null }>>`SELECT attempts, window_started_at, blocked_until FROM auth_login_limits WHERE key_hash = ${item.key} FOR UPDATE`;
      const row = rows[0] ? { attempts: rows[0].attempts, windowStartedAt: rows[0].window_started_at, blockedUntil: rows[0].blocked_until } : undefined;
      if (isRateLimited(row, now, item.threshold)) result.push(item.key);
    }
    return result;
  });
  return blocked.length > 0;
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const parsed = loginSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a username and password.', { credentials: ['Invalid login details.'] });
    const login = parsed.data.usernameOrEmail.trim().toLowerCase();
    const keys: LimitScope[] = [
      { key: loginLimitKey('identifier', login), threshold: IDENTIFIER_ATTEMPT_LIMIT },
      { key: loginLimitKey('address', clientAddress(request)), threshold: ADDRESS_ATTEMPT_LIMIT },
    ];
    await checkLimits(keys);
    const user = await db.user.findFirst({ where: { OR: [{ username: login }, { email: login }], status: 'ACTIVE' }, select: { id: true, name: true, passwordHash: true } });
    const valid = user ? await compare(parsed.data.password, user.passwordHash) : false;
    if (!user || !valid) {
      if (await recordFailedAttempt(keys)) throw new AppError(429, 'LOGIN_RATE_LIMITED', 'Too many failed sign-in attempts. Try again in 15 minutes.', undefined, { retryAfterSeconds: 900 });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'The username or password is incorrect.');
    }
    const token = newSessionToken(); const keyHashes = keys.map((item) => item.key);
    await db.$transaction(async (tx) => {
      for (const key of keyHashes) await tx.$executeRaw`DELETE FROM auth_login_limits WHERE key_hash = ${key}`;
      await tx.userSession.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000) } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'auth.login', module: 'access', requestId } });
    }, { isolationLevel: 'Serializable' });
    const { cookies } = await import('next/headers');
    (await cookies()).set('bms_session', token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: 12 * 60 * 60 });
    return success({ signedIn: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
