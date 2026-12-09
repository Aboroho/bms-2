import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ userId: string }> };
const schema = z.object({ name: z.string().trim().min(1).max(120), username: z.string().trim().toLowerCase().min(3).max(80).regex(/^[a-z0-9._-]+$/), email: z.string().trim().email().max(190).nullable(), password: z.string().min(12).max(256).nullable().optional(), roleId: z.string().min(1).max(30), storeIds: z.array(z.string().min(1).max(30)).min(1).max(100), primaryStoreId: z.string().min(1).max(30), status: z.enum(['ACTIVE', 'INACTIVE']) }).strict();

export async function PATCH(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('users.manage'); const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a valid user profile, role, assigned stores and optional password (at least 12 characters).');
    const { userId } = await params; const input = parsed.data; const storeIds = [...new Set(input.storeIds)];
    if (storeIds.length !== input.storeIds.length || !storeIds.includes(input.primaryStoreId)) throw new AppError(422, 'INVALID_STORE_ASSIGNMENTS', 'Select distinct stores and make the primary store one of the assigned stores.');
    const passwordHash = input.password ? await hash(input.password, 12) : undefined;
    const result = await db.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { publicId: userId }, include: { role: true, stores: { include: { store: true } } } });
      if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
      if (target.id === actor.id && input.status === 'INACTIVE') throw new AppError(409, 'CANNOT_DISABLE_SELF', 'You cannot deactivate your own account.');
      const [role, stores] = await Promise.all([tx.role.findUnique({ where: { publicId: input.roleId }, include: { permissions: { include: { permission: { select: { key: true } } } } } }), tx.store.findMany({ where: { publicId: { in: storeIds }, status: 'ACTIVE' } })]);
      if (!role) throw new AppError(422, 'ROLE_NOT_FOUND', 'Choose an existing role.');
      if (target.id === actor.id && target.roleId !== role.id) throw new AppError(409, 'CANNOT_CHANGE_OWN_ROLE', 'You cannot change your own role. Ask another administrator.');
      if (!actor.isAdministrator && role.permissions.some((item) => !actor.permissions.includes(item.permission.key))) throw new AppError(403, 'PERMISSION_ESCALATION', 'You cannot assign a role with permissions your own account does not have.');
      if (stores.length !== storeIds.length) throw new AppError(422, 'STORE_NOT_AVAILABLE', 'One or more selected stores are inactive or unavailable.');
      const becomingNonAdmin = target.role.name === 'Administrator' && (role.name !== 'Administrator' || input.status !== 'ACTIVE');
      if (becomingNonAdmin) {
        const otherAdmins = await tx.user.count({ where: { id: { not: target.id }, status: 'ACTIVE', role: { name: 'Administrator' } } });
        if (!otherAdmins) throw new AppError(409, 'LAST_ADMINISTRATOR', 'At least one active Administrator account must remain.');
      }
      const before = { name: target.name, username: target.username, email: target.email, status: target.status, role: target.role.name, stores: target.stores.map((item) => ({ id: item.store.publicId, primary: item.isPrimary })) };
      await tx.userStore.deleteMany({ where: { userId: target.id } });
      const user = await tx.user.update({ where: { id: target.id }, data: { name: input.name, username: input.username, email: input.email || null, status: input.status, roleId: role.id, ...(passwordHash ? { passwordHash, mustChangePassword: true } : {}), stores: { create: stores.map((store) => ({ storeId: store.id, isPrimary: store.publicId === input.primaryStoreId })) } } });
      await tx.userSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'access.user_updated', module: 'access', referenceType: 'user', referenceId: user.publicId, requestId, beforeJson: before, afterJson: { name: user.name, username: user.username, email: user.email, status: user.status, role: role.name, stores: stores.map((store) => ({ id: store.publicId, primary: store.publicId === input.primaryStoreId })), passwordReset: Boolean(passwordHash) } } });
      return { id: user.publicId, name: user.name, username: user.username, status: user.status, roleName: role.name, sessionsRevoked: true };
    }, { isolationLevel: 'Serializable' });
    return success(result, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function DELETE(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('users.manage'); const { userId } = await params;
    const result = await db.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { publicId: userId }, include: { role: true } });
      if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
      if (target.id === actor.id) throw new AppError(409, 'CANNOT_DISABLE_SELF', 'You cannot deactivate your own account.');
      if (target.status === 'ACTIVE' && target.role.name === 'Administrator') {
        const others = await tx.user.count({ where: { id: { not: target.id }, status: 'ACTIVE', role: { name: 'Administrator' } } });
        if (!others) throw new AppError(409, 'LAST_ADMINISTRATOR', 'At least one active Administrator account must remain.');
      }
      await tx.user.update({ where: { id: target.id }, data: { status: 'INACTIVE' } });
      await tx.userSession.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'access.user_deactivated', module: 'access', referenceType: 'user', referenceId: target.publicId, requestId, beforeJson: { status: target.status }, afterJson: { status: 'INACTIVE', sessionsRevoked: true } } });
      return { id: target.publicId, status: 'INACTIVE', sessionsRevoked: true };
    }, { isolationLevel: 'Serializable' });
    return success(result, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
