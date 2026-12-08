import { randomUUID } from 'node:crypto';
import { compare } from 'bcryptjs';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { hashToken, newSessionToken } from '@/backend/shared/security/crypto';
import { assertSameOrigin } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const loginSchema = z.object({ usernameOrEmail: z.string().trim().min(1).max(190), password: z.string().min(1).max(256) }).strict();

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const parsed = loginSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a username and password.', { credentials: ['Invalid login details.'] });
    const login = parsed.data.usernameOrEmail;
    const user = await db.user.findFirst({ where: { OR: [{ username: login }, { email: login }], status: 'ACTIVE' }, select: { id: true, name: true, passwordHash: true } });
    const valid = user ? await compare(parsed.data.password, user.passwordHash) : false;
    if (!user || !valid) throw new AppError(401, 'INVALID_CREDENTIALS', 'The username or password is incorrect.');
    const token = newSessionToken();
    await db.$transaction(async (tx) => {
      await tx.userSession.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000) } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'auth.login', module: 'access', requestId } });
    });
    const { cookies } = await import('next/headers');
    (await cookies()).set('bms_session', token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: 12 * 60 * 60 });
    return success({ signedIn: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
