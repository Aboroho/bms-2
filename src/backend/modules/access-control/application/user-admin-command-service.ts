import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";

const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;

export interface UpdateUserCommand {
  version: number;
  name: string;
  username?: string;
  email?: string;
  phone?: string;
  rolePublicId: string;
  assignedStorePublicIds: string[];
  primaryStorePublicId: string;
  status: "active" | "inactive";
}

export class UserAdminCommandError extends Error {
  constructor(readonly reason: "IDEMPOTENCY_REUSED" | "USER_NOT_FOUND" | "ROLE_NOT_FOUND" | "STORE_NOT_FOUND" | "PRIMARY_STORE_NOT_ASSIGNED" | "IDENTIFIER_CONFLICT" | "VERSION_CONFLICT" | "SELF_ROLE_CHANGE" | "LAST_ACTIVE_ADMIN" | "ACTOR_UNAVAILABLE" | "CONCURRENT_REQUEST") {
    super(reason);
    this.name = "UserAdminCommandError";
  }
}

function makeIdempotencyKey(actorId: bigint, routeKey: string, key: string): string {
  return createHash("sha256").update(`${actorId}:${routeKey}:${key}`).digest("hex");
}

function sameRequest(record: { requestHash: string; responseJson: Prisma.JsonValue; responseStatus: number; expiresAt: Date }, hash: string) {
  if (record.expiresAt <= new Date()) return null;
  if (record.requestHash !== hash) throw new UserAdminCommandError("IDEMPOTENCY_REUSED");
  return { data: record.responseJson, status: record.responseStatus, replayed: true };
}

export async function updateUser(userPublicId: string, input: UpdateUserCommand, actorPublicId: string, clientKey: string) {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new UserAdminCommandError("ACTOR_UNAVAILABLE");
  const routeKey = `PATCH:/api/v1/admin/users/${userPublicId}`;
  const key = makeIdempotencyKey(actor.id, routeKey, clientKey);
  const hash = createHash("sha256").update(canonicalJson({ userPublicId, input })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) {
    const replay = sameRequest(existing, hash);
    if (replay) return replay;
  }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date();
      const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) {
        const replay = sameRequest(stored, hash);
        if (replay) return replay;
        await tx.idempotencyRecord.delete({ where: { id: stored.id } });
      }
      const current = await tx.user.findUnique({
        where: { publicId: userPublicId },
        select: { id: true, publicId: true, name: true, username: true, email: true, phone: true, status: true, roleId: true, version: true, role: { select: { code: true } } },
      });
      if (!current) throw new UserAdminCommandError("USER_NOT_FOUND");
      if (current.version !== input.version) throw new UserAdminCommandError("VERSION_CONFLICT");
      const role = await tx.role.findUnique({ where: { publicId: input.rolePublicId }, select: { id: true, publicId: true, name: true } });
      if (!role) throw new UserAdminCommandError("ROLE_NOT_FOUND");
      if (current.id === actor.id && current.roleId !== role.id) throw new UserAdminCommandError("SELF_ROLE_CHANGE");
      if (current.role.code === "administrator" && (input.status !== "active" || current.roleId !== role.id)) {
        // Serialize removal/deactivation checks on the fixed role row so two concurrent
        // requests cannot both observe themselves as non-final administrators.
        await tx.$queryRaw(Prisma.sql`SELECT id FROM roles WHERE code = 'administrator' FOR UPDATE`);
        const activeAdministrators = await tx.user.count({ where: { role: { code: "administrator" }, status: "active" } });
        if (activeAdministrators <= 1) throw new UserAdminCommandError("LAST_ACTIVE_ADMIN");
      }
      const stores = await tx.store.findMany({ where: { publicId: { in: input.assignedStorePublicIds } }, select: { id: true, publicId: true, name: true } });
      if (stores.length !== input.assignedStorePublicIds.length) throw new UserAdminCommandError("STORE_NOT_FOUND");
      const primary = stores.find((store) => store.publicId === input.primaryStorePublicId);
      if (!primary) throw new UserAdminCommandError("PRIMARY_STORE_NOT_ASSIGNED");
      const identifiers: Prisma.UserWhereInput[] = [];
      if (input.username) identifiers.push({ username: input.username });
      if (input.email) identifiers.push({ email: input.email });
      if (identifiers.length && await tx.user.findFirst({ where: { id: { not: current.id }, OR: identifiers }, select: { id: true } })) {
        throw new UserAdminCommandError("IDENTIFIER_CONFLICT");
      }
      const before = { ...current, roleId: input.rolePublicId };
      const changed = await tx.user.updateMany({
        where: { id: current.id, version: input.version },
        data: {
          name: input.name,
          username: input.username ?? null,
          email: input.email ?? null,
          phone: input.phone ?? null,
          roleId: role.id,
          primaryStoreId: primary.id,
          status: input.status,
          updatedById: actor.id,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new UserAdminCommandError("VERSION_CONFLICT");
      await tx.userStore.deleteMany({ where: { userId: current.id } });
      await tx.userStore.createMany({ data: stores.map((store) => ({ userId: current.id, storeId: store.id, isPrimary: store.id === primary.id })) });
      if (input.status === "inactive") {
        await tx.userSession.updateMany({ where: { userId: current.id, revokedAt: null }, data: { revokedAt: now } });
      }
      const user = {
        id: current.publicId,
        name: input.name,
        username: input.username ?? null,
        email: input.email ?? null,
        phone: input.phone ?? null,
        role: { id: role.publicId, name: role.name },
        assignedStores: stores.map((store) => ({ id: store.publicId, name: store.name, isPrimary: store.id === primary.id })),
        primaryStoreId: primary.publicId,
        status: input.status,
        version: input.version + 1,
      };
      await tx.activityLog.create({ data: {
        publicId: createPublicId(), actorUserId: actor.id, action: "updated", module: "users", recordType: "user", recordId: current.id,
        beforeJson: before as unknown as Prisma.InputJsonValue,
        afterJson: user as unknown as Prisma.InputJsonValue,
      } });
      await tx.idempotencyRecord.create({ data: {
        idempotencyKey: key, userId: actor.id, httpMethod: "PATCH", routeKey, requestHash: hash,
        responseStatus: 200, responseJson: { user } as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
      } });
      return { data: { user }, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const replay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (replay) {
        const result = sameRequest(replay, hash);
        if (result) return result;
      }
      throw new UserAdminCommandError("IDENTIFIER_CONFLICT");
    }
    throw error;
  }
}

export async function signOutUserEverywhere(userPublicId: string, actorPublicId: string, clientKey: string) {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new UserAdminCommandError("ACTOR_UNAVAILABLE");
  const routeKey = `POST:/api/v1/admin/users/${userPublicId}/sign-out-everywhere`;
  const key = makeIdempotencyKey(actor.id, routeKey, clientKey);
  const hash = createHash("sha256").update(canonicalJson({ userPublicId })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) {
    const replay = sameRequest(existing, hash);
    if (replay) return replay;
  }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date();
      const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) {
        const replay = sameRequest(stored, hash);
        if (replay) return replay;
        await tx.idempotencyRecord.delete({ where: { id: stored.id } });
      }
      const target = await tx.user.findUnique({ where: { publicId: userPublicId }, select: { id: true, publicId: true, status: true } });
      if (!target) throw new UserAdminCommandError("USER_NOT_FOUND");
      const revoked = await tx.userSession.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: now } });
      const data = { userId: target.publicId, revokedSessions: revoked.count };
      await tx.activityLog.create({ data: {
        publicId: createPublicId(), actorUserId: actor.id, action: "signed_out_everywhere", module: "users", recordType: "user", recordId: target.id,
        afterJson: data as unknown as Prisma.InputJsonValue,
      } });
      await tx.idempotencyRecord.create({ data: {
        idempotencyKey: key, userId: actor.id, httpMethod: "POST", routeKey, requestHash: hash,
        responseStatus: 200, responseJson: data as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
      } });
      return { data, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const replay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (replay) {
        const result = sameRequest(replay, hash);
        if (result) return result;
      }
      throw new UserAdminCommandError("CONCURRENT_REQUEST");
    }
    throw error;
  }
}

function isUniqueConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
