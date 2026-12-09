import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const roleInput = z.object({ name: z.string().trim().min(2).max(80), description: z.string().trim().max(255).nullable().optional(), permissions: z.array(z.string().min(1).max(100)).max(200) }).strict();

export async function GET() {
  const requestId = randomUUID();
  try {
    await requireUser('roles.manage');
    const [roles, permissions] = await Promise.all([
      db.role.findMany({ orderBy: [{ isSystem: 'desc' }, { name: 'asc' }], include: { permissions: { include: { permission: { select: { key: true } } } }, _count: { select: { users: true } } } }),
      db.permission.findMany({ orderBy: { key: 'asc' }, select: { key: true, label: true } }),
    ]);
    return success({ roles: roles.map((role) => ({ id: role.publicId, name: role.name, description: role.description, isSystem: role.isSystem, userCount: role._count.users, permissions: role.permissions.map((item) => item.permission.key) })), permissions }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('roles.manage');
    const parsed = roleInput.safeParse(await request.json()); if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a role name, permissions and optional description.');
    const input = parsed.data;
    const created = await db.$transaction(async (tx) => {
      const permissions = await tx.permission.findMany({ where: { key: { in: input.permissions } }, select: { id: true, key: true } });
      if (permissions.length !== new Set(input.permissions).size) throw new AppError(422, 'UNKNOWN_PERMISSION', 'One or more permission keys are not recognized.');
      if (!actor.isAdministrator && permissions.some((permission) => !actor.permissions.includes(permission.key))) throw new AppError(403, 'PERMISSION_ESCALATION', 'You cannot grant permissions that your own account does not have.');
      const role = await tx.role.create({ data: { name: input.name, description: input.description ?? null, permissions: { create: permissions.map((permission) => ({ permissionId: permission.id })) } } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'access.role_created', module: 'access', referenceType: 'role', referenceId: role.publicId, requestId, afterJson: { name: role.name, permissions: permissions.map((permission) => permission.key) } } });
      return { id: role.publicId, name: role.name, description: role.description, permissions: permissions.map((permission) => permission.key) };
    });
    return success(created, requestId, 201);
  } catch (error) { return toErrorResponse(error, requestId); }
}
