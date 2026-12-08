import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { getDatabase } from "@/backend/shared/infrastructure/database";

const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;

export interface CreateStoreCommand {
  name: string;
  code: string;
  type: "store" | "warehouse";
  address?: string;
  phone?: string;
  status: "active" | "inactive";
}

export interface StoreDto {
  id: string;
  name: string;
  code: string;
  type: "store" | "warehouse";
  address: string | null;
  phone: string | null;
  status: "active" | "inactive";
  version: number;
}

export class StoreCreationError extends Error {
  constructor(readonly reason: "ACTOR_UNAVAILABLE" | "IDEMPOTENCY_REUSED" | "DUPLICATE_CODE" | "NO_ACTIVE_STORE") {
    super(reason);
    this.name = "StoreCreationError";
  }
}

export async function createStore(
  input: CreateStoreCommand,
  actorPublicId: string,
  clientKey: string,
): Promise<{ store: StoreDto; status: number; replayed: boolean }> {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new StoreCreationError("ACTOR_UNAVAILABLE");

  const routeKey = "POST:/api/v1/stores";
  const idempotencyKey = createHash("sha256").update(`${actor.id}:${routeKey}:${clientKey}`).digest("hex");
  const requestHash = createHash("sha256").update(canonicalJson(input)).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
  if (existing && existing.expiresAt > new Date()) {
    if (existing.requestHash !== requestHash) throw new StoreCreationError("IDEMPOTENCY_REUSED");
    return { store: existing.responseJson as unknown as StoreDto, status: existing.responseStatus, replayed: true };
  }

  const now = new Date();
  try {
    return await db.$transaction(async (transaction) => {
      const replay = await transaction.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > now) {
        if (replay.requestHash !== requestHash) throw new StoreCreationError("IDEMPOTENCY_REUSED");
        return { store: replay.responseJson as unknown as StoreDto, status: replay.responseStatus, replayed: true };
      }
      if (replay) await transaction.idempotencyRecord.delete({ where: { id: replay.id } });

      if (input.status === "inactive" && await transaction.store.count({ where: { status: "active" } }) === 0) {
        throw new StoreCreationError("NO_ACTIVE_STORE");
      }
      const duplicate = await transaction.store.findUnique({ where: { code: input.code }, select: { id: true } });
      if (duplicate) throw new StoreCreationError("DUPLICATE_CODE");

      const created = await transaction.store.create({
        data: {
          publicId: createPublicId(),
          name: input.name,
          code: input.code,
          type: input.type,
          address: input.address,
          phone: input.phone,
          status: input.status,
          createdById: actor.id,
        },
        select: {
          id: true,
          publicId: true,
          name: true,
          code: true,
          type: true,
          address: true,
          phone: true,
          status: true,
          version: true,
        },
      });
      const storeDto: StoreDto = {
        id: created.publicId,
        name: created.name,
        code: created.code,
        type: created.type,
        address: created.address,
        phone: created.phone,
        status: created.status,
        version: created.version,
      };
      await transaction.activityLog.create({
        data: {
          publicId: createPublicId(),
          actorUserId: actor.id,
          action: "created",
          module: "stores",
          recordType: "store",
          recordId: created.id,
          afterJson: storeDto as unknown as Prisma.InputJsonValue,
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
          responseJson: storeDto as unknown as Prisma.InputJsonValue,
          expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
        },
      });
      return { store: storeDto, status: 201, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const replay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > new Date()) {
        if (replay.requestHash !== requestHash) throw new StoreCreationError("IDEMPOTENCY_REUSED");
        return { store: replay.responseJson as unknown as StoreDto, status: replay.responseStatus, replayed: true };
      }
      throw new StoreCreationError("DUPLICATE_CODE");
    }
    throw error;
  }
}

function isUniqueConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
