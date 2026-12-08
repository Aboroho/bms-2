import "server-only";
import { createHash } from "node:crypto";
import { Prisma, type StoreType } from "@/generated/prisma/client";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { getDatabase } from "@/backend/shared/infrastructure/database";

const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;
export interface StoreUpdateCommand {
  version: number;
  name?: string;
  code?: string;
  type?: StoreType;
  address?: string | null;
  phone?: string | null;
  status?: "active" | "inactive";
}
export class StoreAdminError extends Error {
  constructor(readonly reason: "ACTOR_UNAVAILABLE" | "STORE_NOT_FOUND" | "VERSION_CONFLICT" | "IDEMPOTENCY_REUSED" | "DUPLICATE_CODE" | "LAST_ACTIVE_STORE" | "CONCURRENT_REQUEST") {
    super(reason);
    this.name = "StoreAdminError";
  }
}

export async function getStoreDetail(storePublicId: string) {
  const store = await getDatabase().store.findUnique({
    where: { publicId: storePublicId },
    select: { publicId: true, name: true, code: true, type: true, address: true, phone: true, status: true, version: true },
  });
  return store ? { id: store.publicId, name: store.name, code: store.code, type: store.type, address: store.address, phone: store.phone, status: store.status, version: store.version } : null;
}

export async function updateStore(
  storePublicId: string,
  input: StoreUpdateCommand,
  actorPublicId: string,
  clientKey: string,
  routeKey = `PATCH:/api/v1/stores/${storePublicId}`,
) {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new StoreAdminError("ACTOR_UNAVAILABLE");
  const idempotencyKey = createHash("sha256").update(`${actor.id}:${routeKey}:${clientKey}`).digest("hex");
  const requestHash = createHash("sha256").update(canonicalJson({ storePublicId, input })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
  if (existing && existing.expiresAt > new Date()) {
    if (existing.requestHash !== requestHash) throw new StoreAdminError("IDEMPOTENCY_REUSED");
    return { data: { store: existing.responseJson }, status: existing.responseStatus, replayed: true };
  }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date();
      const replay = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > now) {
        if (replay.requestHash !== requestHash) throw new StoreAdminError("IDEMPOTENCY_REUSED");
        return { data: { store: replay.responseJson }, status: replay.responseStatus, replayed: true };
      }
      if (replay) await tx.idempotencyRecord.delete({ where: { id: replay.id } });
      const current = await tx.store.findUnique({ where: { publicId: storePublicId } });
      if (!current) throw new StoreAdminError("STORE_NOT_FOUND");
      if (current.version !== input.version) throw new StoreAdminError("VERSION_CONFLICT");
      const nextStatus = input.status ?? current.status;
      if (current.status === "active" && nextStatus === "inactive") {
        // Lock current active stores before counting so concurrent deactivations cannot leave none.
        await tx.$queryRaw(Prisma.sql`SELECT id FROM stores WHERE status = 'active' FOR UPDATE`);
        const activeCount = await tx.store.count({ where: { status: "active" } });
        if (activeCount <= 1) throw new StoreAdminError("LAST_ACTIVE_STORE");
      }
      const nextCode = input.code ?? current.code;
      const duplicate = await tx.store.findFirst({ where: { code: nextCode, id: { not: current.id } }, select: { id: true } });
      if (duplicate) throw new StoreAdminError("DUPLICATE_CODE");
      const updatedCount = await tx.store.updateMany({
        where: { id: current.id, version: input.version },
        data: {
          name: input.name ?? current.name,
          code: nextCode,
          type: input.type ?? current.type,
          address: input.address === undefined ? current.address : input.address,
          phone: input.phone === undefined ? current.phone : input.phone,
          status: nextStatus,
          updatedById: actor.id,
          version: { increment: 1 },
        },
      });
      if (updatedCount.count !== 1) throw new StoreAdminError("VERSION_CONFLICT");
      const store = {
        id: current.publicId,
        name: input.name ?? current.name,
        code: nextCode,
        type: input.type ?? current.type,
        address: input.address === undefined ? current.address : input.address,
        phone: input.phone === undefined ? current.phone : input.phone,
        status: nextStatus,
        version: input.version + 1,
      };
      await tx.activityLog.create({ data: {
        publicId: createPublicId(), actorUserId: actor.id, action: "updated", module: "stores", recordType: "store", recordId: current.id,
        beforeJson: { name: current.name, code: current.code, type: current.type, address: current.address, phone: current.phone, status: current.status, version: current.version } as unknown as Prisma.InputJsonValue,
        afterJson: store as unknown as Prisma.InputJsonValue,
      } });
      await tx.idempotencyRecord.create({ data: {
        idempotencyKey, userId: actor.id, httpMethod: routeKey.startsWith("PATCH:") ? "PATCH" : "POST", routeKey,
        requestHash, responseStatus: 200, responseJson: store as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
      } });
      return { data: { store }, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const replay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > new Date()) {
        if (replay.requestHash !== requestHash) throw new StoreAdminError("IDEMPOTENCY_REUSED");
        return { data: { store: replay.responseJson }, status: replay.responseStatus, replayed: true };
      }
      throw new StoreAdminError("DUPLICATE_CODE");
    }
    throw error;
  }
}

function isUniqueConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
