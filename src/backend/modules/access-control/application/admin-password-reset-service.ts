import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { hashPassword } from "../domain/password";

const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;

export class AdminPasswordResetError extends Error {
  constructor(readonly reason: "ACTOR_UNAVAILABLE" | "USER_NOT_FOUND" | "VERSION_CONFLICT" | "IDEMPOTENCY_REUSED" | "CONCURRENT_REQUEST") {
    super(reason);
    this.name = "AdminPasswordResetError";
  }
}

export async function resetUserPasswordByAdmin(
  userPublicId: string,
  input: { version: number; temporaryPassword: string },
  actorPublicId: string,
  clientKey: string,
) {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new AdminPasswordResetError("ACTOR_UNAVAILABLE");
  const routeKey = `POST:/api/v1/admin/users/${userPublicId}/reset-password`;
  const idempotencyKey = createHash("sha256").update(`${actor.id}:${routeKey}:${clientKey}`).digest("hex");
  const requestHash = createHash("sha256").update(canonicalJson({ userPublicId, version: input.version, temporaryPassword: input.temporaryPassword })).digest("hex");
  const currentRecord = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
  if (currentRecord && currentRecord.expiresAt > new Date()) {
    if (currentRecord.requestHash !== requestHash) throw new AdminPasswordResetError("IDEMPOTENCY_REUSED");
    return { data: currentRecord.responseJson, status: currentRecord.responseStatus, replayed: true };
  }
  const passwordHash = await hashPassword(input.temporaryPassword);
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date();
      const replay = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > now) {
        if (replay.requestHash !== requestHash) throw new AdminPasswordResetError("IDEMPOTENCY_REUSED");
        return { data: replay.responseJson, status: replay.responseStatus, replayed: true };
      }
      if (replay) await tx.idempotencyRecord.delete({ where: { id: replay.id } });
      const user = await tx.user.findUnique({ where: { publicId: userPublicId }, select: { id: true, publicId: true, version: true, mustChangePassword: true } });
      if (!user) throw new AdminPasswordResetError("USER_NOT_FOUND");
      if (user.version !== input.version) throw new AdminPasswordResetError("VERSION_CONFLICT");
      const updated = await tx.user.updateMany({
        where: { id: user.id, version: input.version },
        data: {
          passwordHash,
          mustChangePassword: true,
          updatedById: actor.id,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) throw new AdminPasswordResetError("VERSION_CONFLICT");
      await tx.userSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } });
      const userResult = { id: user.publicId, mustChangePassword: true, version: input.version + 1 };
      await tx.activityLog.create({ data: {
        publicId: createPublicId(), actorUserId: actor.id, action: "password_reset", module: "users", recordType: "user", recordId: user.id,
        beforeJson: { mustChangePassword: user.mustChangePassword, version: user.version } as unknown as Prisma.InputJsonValue,
        afterJson: userResult as unknown as Prisma.InputJsonValue,
      } });
      const responseJson = { user: userResult };
      await tx.idempotencyRecord.create({ data: {
        idempotencyKey, userId: actor.id, httpMethod: "POST", routeKey, requestHash,
        responseStatus: 200, responseJson: responseJson as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
      } });
      return { data: responseJson, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const concurrentReplay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (concurrentReplay && concurrentReplay.expiresAt > new Date()) {
        if (concurrentReplay.requestHash !== requestHash) throw new AdminPasswordResetError("IDEMPOTENCY_REUSED");
        return { data: concurrentReplay.responseJson, status: concurrentReplay.responseStatus, replayed: true };
      }
      throw new AdminPasswordResetError("CONCURRENT_REQUEST");
    }
    throw error;
  }
}

function isUniqueConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
