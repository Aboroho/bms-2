import 'server-only';
import { cookies } from 'next/headers';
import { db } from '@/backend/infrastructure/database/client';
import { hashToken } from '@/backend/shared/security/crypto';
import { AppError } from '@/backend/shared/http/errors';

export const SESSION_COOKIE = 'bms_session';
const COOKIE_OPTIONS = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict' as const, path: '/', maxAge: 60 * 60 * 12 };

export async function createSession(userId: number, token: string) {
  await db.userSession.create({ data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + COOKIE_OPTIONS.maxAge * 1000) } });
  (await cookies()).set(SESSION_COOKIE, token, COOKIE_OPTIONS);
}

export async function revokeSession(token: string) {
  await db.userSession.updateMany({ where: { tokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
  (await cookies()).delete(SESSION_COOKIE);
}

export async function requireUser(requiredPermission?: string) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  const session = await db.userSession.findFirst({
    where: { tokenHash: hashToken(token), revokedAt: null, expiresAt: { gt: new Date() }, user: { status: 'ACTIVE' } },
    include: { user: { include: { role: { include: { permissions: { include: { permission: true } } } }, stores: { include: { store: true } } } } },
  });
  if (!session) throw new AppError(401, 'UNAUTHENTICATED', 'Your session has expired. Sign in again.');
  const permissionKeys = session.user.role.permissions.map(({ permission }) => permission.key);
  if (requiredPermission && !permissionKeys.includes(requiredPermission)) throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
  const isAdministrator = session.user.role.name === 'Administrator';
  const assignedStores = isAdministrator
    ? await db.store.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { publicId: true, name: true, id: true } })
    : session.user.stores.map(({ store, isPrimary }) => ({ ...store, isPrimary }));
  return {
    id: session.user.id,
    publicId: session.user.publicId,
    name: session.user.name,
    username: session.user.username,
    mustChangePassword: session.user.mustChangePassword,
    role: { id: session.user.role.publicId, name: session.user.role.name },
    isAdministrator,
    permissions: permissionKeys,
    assignedStores: assignedStores.map((store) => ({ id: store.publicId, name: store.name, isPrimary: 'isPrimary' in store ? store.isPrimary : store.id === session.user.stores.find(({ isPrimary }) => isPrimary)?.store.id })),
  };
}

export function assertSameOrigin(request: Request) {
  const origin = request.headers.get('origin');
  const allowedOrigin = process.env.APP_ORIGIN ?? new URL(request.url).origin;
  if (!origin || new URL(origin).origin !== new URL(allowedOrigin).origin) {
    throw new AppError(403, 'CSRF_ORIGIN_REJECTED', 'The request origin could not be verified.');
  }
}
