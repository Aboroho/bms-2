import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { getDatabase } from "@/backend/shared/infrastructure/database";

const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;

export interface RoleDto {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  userCount: number;
  permissionCodes: string[];
  version: number;
}

export class RoleCommandError extends Error {
  constructor(readonly reason: "ACTOR_UNAVAILABLE" | "IDEMPOTENCY_REUSED" | "ROLE_NAME_CONFLICT" | "PERMISSION_NOT_FOUND" | "ROLE_NOT_FOUND" | "ROLE_FIXED" | "ROLE_ASSIGNED" | "VERSION_CONFLICT" | "CONCURRENT_REQUEST") {
    super(reason);
    this.name = "RoleCommandError";
  }
}

export async function createRole(
  input: { name: string; description?: string; permissionCodes: string[] },
  actorPublicId: string,
  clientKey: string,
  routeKey = "POST:/api/v1/admin/roles",
): Promise<{ role: RoleDto; status: number; replayed: boolean }> {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new RoleCommandError("ACTOR_UNAVAILABLE");

  const normalized = { ...input, permissionCodes: [...new Set(input.permissionCodes)].sort() };
  const idempotencyKey = createHash("sha256").update(`${actor.id}:${routeKey}:${clientKey}`).digest("hex");
  const requestHash = createHash("sha256").update(canonicalJson(normalized)).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
  if (existing && existing.expiresAt > new Date()) {
    if (existing.requestHash !== requestHash) throw new RoleCommandError("IDEMPOTENCY_REUSED");
    return { role: existing.responseJson as unknown as RoleDto, status: existing.responseStatus, replayed: true };
  }

  const now = new Date();
  try {
    return await db.$transaction(async (transaction) => {
      const replay = await transaction.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > now) {
        if (replay.requestHash !== requestHash) throw new RoleCommandError("IDEMPOTENCY_REUSED");
        return { role: replay.responseJson as unknown as RoleDto, status: replay.responseStatus, replayed: true };
      }
      if (replay) await transaction.idempotencyRecord.delete({ where: { id: replay.id } });

      if (await transaction.role.findUnique({ where: { name: normalized.name }, select: { id: true } })) {
        throw new RoleCommandError("ROLE_NAME_CONFLICT");
      }
      const permissions = await transaction.permission.findMany({
        where: { code: { in: normalized.permissionCodes } },
        select: { id: true, code: true },
      });
      if (permissions.length !== normalized.permissionCodes.length) throw new RoleCommandError("PERMISSION_NOT_FOUND");

      const publicId = createPublicId();
      const role = await transaction.role.create({
        data: {
          publicId,
          code: `custom_${publicId.toLowerCase()}`,
          name: normalized.name,
          description: normalized.description,
          isSystem: false,
          permissions: { create: permissions.map(({ id }) => ({ permission: { connect: { id } } })) },
        },
        select: {
          id: true,
          publicId: true,
          name: true,
          description: true,
          isSystem: true,
          version: true,
          permissions: { select: { permission: { select: { code: true } } } },
        },
      });
      const dto: RoleDto = {
        id: role.publicId,
        name: role.name,
        description: role.description,
        isSystem: role.isSystem,
        userCount: 0,
        permissionCodes: role.permissions.map(({ permission }) => permission.code).sort(),
        version: role.version,
      };
      await transaction.activityLog.create({
        data: {
          publicId: createPublicId(),
          actorUserId: actor.id,
          action: "created",
          module: "roles",
          recordType: "role",
          recordId: role.id,
          afterJson: dto as unknown as Prisma.InputJsonValue,
        },
      });
      await transaction.idempotencyRecord.create({
        data: {
          idempotencyKey,
          userId: actor.id,
          httpMethod: "POST",
          routeKey,
          requestHash,
          responseStatus: 201,
          responseJson: dto as unknown as Prisma.InputJsonValue,
          expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
        },
      });
      return { role: dto, status: 201, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const replay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > new Date()) {
        if (replay.requestHash !== requestHash) throw new RoleCommandError("IDEMPOTENCY_REUSED");
        return { role: replay.responseJson as unknown as RoleDto, status: replay.responseStatus, replayed: true };
      }
      throw new RoleCommandError("ROLE_NAME_CONFLICT");
    }
    throw error;
  }
}

export async function duplicateRole(
  sourcePublicId: string,
  newName: string,
  actorPublicId: string,
  clientKey: string,
): Promise<{ role: RoleDto; status: number; replayed: boolean }> {
  const source = await getDatabase().role.findUnique({
    where: { publicId: sourcePublicId },
    include: { permissions: { include: { permission: { select: { code: true } } } } },
  });
  if (!source) throw new RoleCommandError("ROLE_NOT_FOUND");
  return createRole({
    name: newName,
    description: source.description ?? undefined,
    permissionCodes: source.permissions.map(({ permission }) => permission.code),
  }, actorPublicId, clientKey, `POST:/api/v1/admin/roles/${sourcePublicId}/duplicate`);
}

export async function updateRole(
  rolePublicId: string,
  input: { version: number; name: string; description?: string; permissionCodes: string[] },
  actorPublicId: string,
  clientKey: string,
): Promise<{ role: RoleDto; status: number; replayed: boolean }> {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new RoleCommandError("ACTOR_UNAVAILABLE");

  const normalized = { ...input, permissionCodes: [...new Set(input.permissionCodes)].sort() };
  const routeKey = `PATCH:/api/v1/admin/roles/${rolePublicId}`;
  const idempotencyKey = createHash("sha256").update(`${actor.id}:${routeKey}:${clientKey}`).digest("hex");
  const requestHash = createHash("sha256").update(canonicalJson(normalized)).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
  if (existing && existing.expiresAt > new Date()) {
    if (existing.requestHash !== requestHash) throw new RoleCommandError("IDEMPOTENCY_REUSED");
    return { role: existing.responseJson as unknown as RoleDto, status: existing.responseStatus, replayed: true };
  }

  const now = new Date();
  try {
    return await db.$transaction(async (transaction) => {
      const replay = await transaction.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > now) {
        if (replay.requestHash !== requestHash) throw new RoleCommandError("IDEMPOTENCY_REUSED");
        return { role: replay.responseJson as unknown as RoleDto, status: replay.responseStatus, replayed: true };
      }
      if (replay) await transaction.idempotencyRecord.delete({ where: { id: replay.id } });

      const before = await transaction.role.findUnique({
        where: { publicId: rolePublicId },
        include: {
          permissions: { include: { permission: { select: { code: true } } } },
          _count: { select: { users: true } },
        },
      });
      if (!before) throw new RoleCommandError("ROLE_NOT_FOUND");
      if (before.isSystem) throw new RoleCommandError("ROLE_FIXED");
      if (before.version !== normalized.version) throw new RoleCommandError("VERSION_CONFLICT");
      const description = normalized.description === undefined ? before.description : normalized.description;
      const permissions = await transaction.permission.findMany({
        where: { code: { in: normalized.permissionCodes } },
        select: { id: true, code: true },
      });
      if (permissions.length !== normalized.permissionCodes.length) throw new RoleCommandError("PERMISSION_NOT_FOUND");

      const updated = await transaction.role.updateMany({
        where: { id: before.id, version: normalized.version, isSystem: false },
        data: {
          name: normalized.name,
          description,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) throw new RoleCommandError("VERSION_CONFLICT");
      await transaction.rolePermission.deleteMany({ where: { roleId: before.id } });
      if (permissions.length) {
        await transaction.rolePermission.createMany({
          data: permissions.map(({ id }) => ({ roleId: before.id, permissionId: id })),
          skipDuplicates: true,
        });
      }

      const dto: RoleDto = {
        id: before.publicId,
        name: normalized.name,
        description,
        isSystem: false,
        userCount: before._count.users,
        permissionCodes: permissions.map(({ code }) => code).sort(),
        version: normalized.version + 1,
      };
      const beforeDto: RoleDto = {
        id: before.publicId,
        name: before.name,
        description: before.description,
        isSystem: before.isSystem,
        userCount: before._count.users,
        permissionCodes: before.permissions.map(({ permission }) => permission.code).sort(),
        version: before.version,
      };
      await transaction.activityLog.create({
        data: {
          publicId: createPublicId(),
          actorUserId: actor.id,
          action: "updated",
          module: "roles",
          recordType: "role",
          recordId: before.id,
          beforeJson: beforeDto as unknown as Prisma.InputJsonValue,
          afterJson: dto as unknown as Prisma.InputJsonValue,
        },
      });
      await transaction.idempotencyRecord.create({
        data: {
          idempotencyKey,
          userId: actor.id,
          httpMethod: "PATCH",
          routeKey,
          requestHash,
          responseStatus: 200,
          responseJson: dto as unknown as Prisma.InputJsonValue,
          expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
        },
      });
      return { role: dto, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const replay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > new Date()) {
        if (replay.requestHash !== requestHash) throw new RoleCommandError("IDEMPOTENCY_REUSED");
        return { role: replay.responseJson as unknown as RoleDto, status: replay.responseStatus, replayed: true };
      }
      throw new RoleCommandError("ROLE_NAME_CONFLICT");
    }
    throw error;
  }
}

export async function deleteRole(
  rolePublicId: string,
  actorPublicId: string,
  clientKey: string,
): Promise<{ data: { deleted: true; roleId: string }; status: number; replayed: boolean }> {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new RoleCommandError("ACTOR_UNAVAILABLE");

  const routeKey = `DELETE:/api/v1/admin/roles/${rolePublicId}`;
  const idempotencyKey = createHash("sha256").update(`${actor.id}:${routeKey}:${clientKey}`).digest("hex");
  const requestHash = createHash("sha256").update(canonicalJson({ rolePublicId })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
  if (existing && existing.expiresAt > new Date()) {
    if (existing.requestHash !== requestHash) throw new RoleCommandError("IDEMPOTENCY_REUSED");
    return { data: existing.responseJson as { deleted: true; roleId: string }, status: existing.responseStatus, replayed: true };
  }

  const now = new Date();
  try {
    return await db.$transaction(async (transaction) => {
      const replay = await transaction.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > now) {
        if (replay.requestHash !== requestHash) throw new RoleCommandError("IDEMPOTENCY_REUSED");
        return { data: replay.responseJson as { deleted: true; roleId: string }, status: replay.responseStatus, replayed: true };
      }
      if (replay) await transaction.idempotencyRecord.delete({ where: { id: replay.id } });

      const role = await transaction.role.findUnique({
        where: { publicId: rolePublicId },
        include: { _count: { select: { users: true } } },
      });
      if (!role) throw new RoleCommandError("ROLE_NOT_FOUND");
      if (role.isSystem) throw new RoleCommandError("ROLE_FIXED");
      if (role._count.users > 0) throw new RoleCommandError("ROLE_ASSIGNED");
      const data = { deleted: true as const, roleId: rolePublicId };

      await transaction.activityLog.create({
        data: {
          publicId: createPublicId(),
          actorUserId: actor.id,
          action: "deleted",
          module: "roles",
          recordType: "role",
          recordId: role.id,
          beforeJson: {
            publicId: role.publicId,
            name: role.name,
            code: role.code,
            description: role.description,
            isSystem: role.isSystem,
          },
        },
      });
      await transaction.role.delete({ where: { id: role.id } });
      await transaction.idempotencyRecord.create({
        data: {
          idempotencyKey,
          userId: actor.id,
          httpMethod: "DELETE",
          routeKey,
          requestHash,
          responseStatus: 200,
          responseJson: data as unknown as Prisma.InputJsonValue,
          expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
        },
      });
      return { data, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const replay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > new Date()) {
        if (replay.requestHash !== requestHash) throw new RoleCommandError("IDEMPOTENCY_REUSED");
        return { data: replay.responseJson as { deleted: true; roleId: string }, status: replay.responseStatus, replayed: true };
      }
      throw new RoleCommandError("CONCURRENT_REQUEST");
    }
    throw error;
  }
}

function isUniqueConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
