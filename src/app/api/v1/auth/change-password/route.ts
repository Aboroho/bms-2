import { randomUUID } from 'node:crypto';
import { compare, hash } from 'bcryptjs';
import { z } from 'zod';
import { cookies } from 'next/headers';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser, SESSION_COOKIE } from '@/backend/modules/access/application/session';
import { hashToken } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const schema = z.object({ currentPassword: z.string().min(1).max(256), newPassword: z.string().min(12).max(256) }).strict();

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser(); const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    const parsed = schema.safeParse(await request.json()); if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Enter your current password and a new password of at least 12 characters.');
    const input = parsed.data; const user = await db.user.findUnique({ where: { id: actor.id }, select: { passwordHash: true } });
    if (!user || !await compare(input.currentPassword, user.passwordHash)) throw new AppError(422, 'CURRENT_PASSWORD_INVALID', 'The current password is incorrect.');
    if (await compare(input.newPassword, user.passwordHash)) throw new AppError(422, 'PASSWORD_REUSED', 'Choose a new password that differs from your current password.');
    const passwordHash = await hash(input.newPassword, 12); const tokenHash = hashToken(token);
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: actor.id }, data: { passwordHash, mustChangePassword: false } });
      await tx.userSession.updateMany({ where: { userId: actor.id, tokenHash: { not: tokenHash }, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'auth.password_changed', module: 'access', referenceType: 'user', referenceId: actor.publicId, requestId, afterJson: { otherSessionsRevoked: true } } });
    });
    return success({ changed: true, otherSessionsRevoked: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
