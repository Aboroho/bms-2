import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const userInput = z.object({ name: z.string().trim().min(1).max(120), username: z.string().trim().toLowerCase().min(3).max(80).regex(/^[a-z0-9._-]+$/), email: z.string().trim().email().max(190).nullable().optional(), password: z.string().min(12).max(256), roleId: z.string().min(1).max(30), storeIds: z.array(z.string().min(1).max(30)).min(1).max(100), primaryStoreId: z.string().min(1).max(30), status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE') }).strict();

export async function GET() {
  const requestId = randomUUID();
  try {
    await requireUser('users.manage');
    const [users, roles, stores] = await Promise.all([
      db.user.findMany({ orderBy: { name: 'asc' }, include: { role: { select: { publicId: true, name: true } }, stores: { include: { store: { select: { publicId: true, name: true } } }, orderBy: { store: { name: 'asc' } } } } }),
      db.role.findMany({ orderBy: { name: 'asc' }, select: { publicId: true, name: true } }),
      db.store.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { publicId: true, name: true, code: true } }),
    ]);
    return success({ users: users.map((user) => ({ id: user.publicId, name: user.name, username: user.username, email: user.email, status: user.status, roleId: user.role.publicId, roleName: user.role.name, stores: user.stores.map((item) => ({ id: item.store.publicId, name: item.store.name, isPrimary: item.isPrimary })) })), roles, stores }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('users.manage'); const parsed = userInput.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a valid user profile, role, password (at least 12 characters) and assigned stores.');
    const input = parsed.data; const storeIds = [...new Set(input.storeIds)];
    if (storeIds.length !== input.storeIds.length || !storeIds.includes(input.primaryStoreId)) throw new AppError(422, 'INVALID_STORE_ASSIGNMENTS', 'Select distinct stores and make the primary store one of the assigned stores.');
    const passwordHash = await hash(input.password, 12);
    const result = await db.$transaction(async (tx) => {
      const [role, stores] = await Promise.all([tx.role.findUnique({ where: { publicId: input.roleId }, include: { permissions: { include: { permission: { select: { key: true } } } } } }), tx.store.findMany({ where: { publicId: { in: storeIds }, status: 'ACTIVE' } })]);
      if (!role) throw new AppError(422, 'ROLE_NOT_FOUND', 'Choose an existing role.');
      if (!actor.isAdministrator && role.permissions.some((item) => !actor.permissions.includes(item.permission.key))) throw new AppError(403, 'PERMISSION_ESCALATION', 'You cannot assign a role with permissions your own account does not have.');
      if (stores.length !== storeIds.length) throw new AppError(422, 'STORE_NOT_AVAILABLE', 'One or more selected stores are inactive or unavailable.');
      const user = await tx.user.create({ data: { name: input.name, username: input.username, email: input.email || null, passwordHash, status: input.status, mustChangePassword: true, roleId: role.id, stores: { create: stores.map((store) => ({ storeId: store.id, isPrimary: store.publicId === input.primaryStoreId })) } } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'access.user_created', module: 'access', referenceType: 'user', referenceId: user.publicId, requestId, afterJson: { name: user.name, username: user.username, role: role.name, stores: stores.map((store) => store.publicId), status: user.status } } });
      return { id: user.publicId, name: user.name, username: user.username, roleName: role.name, status: user.status };
    });
    return success(result, requestId, 201);
  } catch (error) { return toErrorResponse(error, requestId); }
}
