import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ roleId: string }> };
const schema = z.object({ name: z.string().trim().min(2).max(80), description: z.string().trim().max(255).nullable(), permissions: z.array(z.string().min(1).max(100)).max(200) }).strict();

export async function PATCH(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('roles.manage'); const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a role name, description and valid permissions.');
    const { roleId } = await params; const input = parsed.data;
    const result = await db.$transaction(async (tx) => {
      const role = await tx.role.findUnique({ where: { publicId: roleId }, include: { permissions: { include: { permission: { select: { key: true } } } } } });
      if (!role) throw new AppError(404, 'ROLE_NOT_FOUND', 'Role not found.');
      if (role.isSystem) throw new AppError(409, 'SYSTEM_ROLE_PROTECTED', 'System roles cannot be renamed or have their permissions changed.');
      const permissions = await tx.permission.findMany({ where: { key: { in: input.permissions } }, select: { id: true, key: true } });
      if (permissions.length !== new Set(input.permissions).size) throw new AppError(422, 'UNKNOWN_PERMISSION', 'One or more permission keys are not recognized.');
      if (!actor.isAdministrator && permissions.some((permission) => !actor.permissions.includes(permission.key))) throw new AppError(403, 'PERMISSION_ESCALATION', 'You cannot grant permissions that your own account does not have.');
      const before = { name: role.name, description: role.description, permissions: role.permissions.map((item) => item.permission.key) };
      await tx.role.update({ where: { id: role.id }, data: { name: input.name, description: input.description, permissions: { deleteMany: {}, create: permissions.map((permission) => ({ permissionId: permission.id })) } } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'access.role_updated', module: 'access', referenceType: 'role', referenceId: role.publicId, requestId, beforeJson: before, afterJson: { name: input.name, description: input.description, permissions: permissions.map((permission) => permission.key) } } });
      return { id: role.publicId, name: input.name, description: input.description, permissions: permissions.map((permission) => permission.key) };
    });
    return success(result, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function DELETE(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('roles.manage'); const { roleId } = await params;
    await db.$transaction(async (tx) => {
      const role = await tx.role.findUnique({ where: { publicId: roleId }, include: { _count: { select: { users: true } } } });
      if (!role) throw new AppError(404, 'ROLE_NOT_FOUND', 'Role not found.');
      if (role.isSystem) throw new AppError(409, 'SYSTEM_ROLE_PROTECTED', 'System roles cannot be deleted.');
      if (role._count.users) throw new AppError(409, 'ROLE_IN_USE', 'Roles assigned to users cannot be deleted. Reassign users first.');
      await tx.role.delete({ where: { id: role.id } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'access.role_deleted', module: 'access', referenceType: 'role', referenceId: role.publicId, requestId, beforeJson: { name: role.name } } });
    });
    return success({ id: roleId, deleted: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
