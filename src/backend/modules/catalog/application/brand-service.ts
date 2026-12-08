import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";

const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;
export type BrandStatus = "active" | "inactive";
export class BrandCommandError extends Error {
  constructor(readonly reason: "ACTOR_UNAVAILABLE" | "BRAND_NOT_FOUND" | "VERSION_CONFLICT" | "NAME_CONFLICT" | "IDEMPOTENCY_REUSED" | "BRAND_IN_USE" | "CONCURRENT_REQUEST") {
    super(reason); this.name = "BrandCommandError";
  }
}
function slugify(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 140) || "brand";
}
function idempotency(actorId: bigint, routeKey: string, clientKey: string): string {
  return createHash("sha256").update(`${actorId}:${routeKey}:${clientKey}`).digest("hex");
}
function checkReplay(record: { requestHash: string; responseJson: Prisma.JsonValue; responseStatus: number; expiresAt: Date }, requestHash: string) {
  if (record.expiresAt <= new Date()) return null;
  if (record.requestHash !== requestHash) throw new BrandCommandError("IDEMPOTENCY_REUSED");
  return { data: record.responseJson, status: record.responseStatus, replayed: true };
}

export async function getBrandDetail(brandPublicId: string) {
  const brand = await getDatabase().brand.findUnique({
    where: { publicId: brandPublicId },
    select: { publicId: true, name: true, status: true, version: true, _count: { select: { products: true } } },
  });
  return brand ? { id: brand.publicId, name: brand.name, status: brand.status, version: brand.version, productCount: brand._count.products } : null;
}

export async function listBrands(options: { search?: string; status?: BrandStatus } = {}) {
  const brands = await getDatabase().brand.findMany({
    where: {
      ...(options.status ? { status: options.status } : {}),
      ...(options.search ? { name: { contains: options.search } } : {}),
    },
    orderBy: { name: "asc" },
    select: { id: true, publicId: true, name: true, status: true, version: true, _count: { select: { products: true } } },
  });
  return brands.map((brand) => ({ id: brand.publicId, name: brand.name, status: brand.status, version: brand.version, productCount: brand._count.products }));
}

export async function createBrand(input: { name: string; status: BrandStatus }, actorPublicId: string, clientKey: string) {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new BrandCommandError("ACTOR_UNAVAILABLE");
  const routeKey = "POST:/api/v1/catalog/brands";
  const key = idempotency(actor.id, routeKey, clientKey);
  const hash = createHash("sha256").update(canonicalJson(input)).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) { const replay = checkReplay(existing, hash); if (replay) return replay; }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date();
      const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) { const replay = checkReplay(stored, hash); if (replay) return replay; await tx.idempotencyRecord.delete({ where: { id: stored.id } }); }
      if (await tx.brand.findFirst({ where: { name: input.name }, select: { id: true } })) throw new BrandCommandError("NAME_CONFLICT");
      let slug = slugify(input.name);
      if (await tx.brand.findUnique({ where: { slug }, select: { id: true } })) slug = `${slug.slice(0, 130)}-${createPublicId().slice(-8).toLowerCase()}`;
      const created = await tx.brand.create({ data: { publicId: createPublicId(), name: input.name, slug, status: input.status, createdById: actor.id }, select: { id: true, publicId: true, name: true, status: true, version: true } });
      const brand = { id: created.publicId, name: created.name, status: created.status, version: created.version, productCount: 0 };
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "created", module: "catalog", recordType: "brand", recordId: created.id, afterJson: brand as unknown as Prisma.InputJsonValue } });
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "POST", routeKey, requestHash: hash, responseStatus: 201, responseJson: brand as unknown as Prisma.InputJsonValue, expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS) } });
      return { data: { brand }, status: 201, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUnique(error)) {
      const replay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (replay) { const result = checkReplay(replay, hash); if (result) return result; }
      throw new BrandCommandError("NAME_CONFLICT");
    }
    throw error;
  }
}

export async function updateBrand(brandPublicId: string, input: { version: number; name: string; status: BrandStatus }, actorPublicId: string, clientKey: string) {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new BrandCommandError("ACTOR_UNAVAILABLE");
  const routeKey = `PATCH:/api/v1/catalog/brands/${brandPublicId}`;
  const key = idempotency(actor.id, routeKey, clientKey);
  const hash = createHash("sha256").update(canonicalJson({ brandPublicId, input })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) { const replay = checkReplay(existing, hash); if (replay) return replay; }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date();
      const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) { const replay = checkReplay(stored, hash); if (replay) return replay; await tx.idempotencyRecord.delete({ where: { id: stored.id } }); }
      const current = await tx.brand.findUnique({ where: { publicId: brandPublicId }, select: { id: true, publicId: true, name: true, slug: true, status: true, version: true, _count: { select: { products: true } } } });
      if (!current) throw new BrandCommandError("BRAND_NOT_FOUND");
      if (current.version !== input.version) throw new BrandCommandError("VERSION_CONFLICT");
      if (input.name !== current.name && await tx.brand.findFirst({ where: { name: input.name, id: { not: current.id } }, select: { id: true } })) throw new BrandCommandError("NAME_CONFLICT");
      let slug = current.slug;
      if (input.name !== current.name) {
        slug = slugify(input.name);
        if (await tx.brand.findFirst({ where: { slug, id: { not: current.id } }, select: { id: true } })) slug = `${slug.slice(0, 130)}-${current.publicId.slice(-8).toLowerCase()}`;
      }
      const changed = await tx.brand.updateMany({ where: { id: current.id, version: input.version }, data: { name: input.name, slug, status: input.status, updatedById: actor.id, version: { increment: 1 } } });
      if (changed.count !== 1) throw new BrandCommandError("VERSION_CONFLICT");
      const brand = { id: current.publicId, name: input.name, status: input.status, version: input.version + 1, productCount: current._count.products };
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "updated", module: "catalog", recordType: "brand", recordId: current.id, beforeJson: { name: current.name, status: current.status, version: current.version } as unknown as Prisma.InputJsonValue, afterJson: brand as unknown as Prisma.InputJsonValue } });
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "PATCH", routeKey, requestHash: hash, responseStatus: 200, responseJson: brand as unknown as Prisma.InputJsonValue, expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS) } });
      return { data: { brand }, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUnique(error)) {
      const replay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (replay) { const result = checkReplay(replay, hash); if (result) return result; }
      throw new BrandCommandError("NAME_CONFLICT");
    }
    throw error;
  }
}

export async function deleteBrand(brandPublicId: string, actorPublicId: string, clientKey: string) {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new BrandCommandError("ACTOR_UNAVAILABLE");
  const routeKey = `DELETE:/api/v1/catalog/brands/${brandPublicId}`;
  const key = idempotency(actor.id, routeKey, clientKey);
  const hash = createHash("sha256").update(canonicalJson({ brandPublicId })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) { const replay = checkReplay(existing, hash); if (replay) return replay; }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date();
      const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) { const replay = checkReplay(stored, hash); if (replay) return replay; await tx.idempotencyRecord.delete({ where: { id: stored.id } }); }
      const current = await tx.brand.findUnique({ where: { publicId: brandPublicId }, select: { id: true, publicId: true, name: true, status: true, version: true, _count: { select: { products: true } } } });
      if (!current) throw new BrandCommandError("BRAND_NOT_FOUND");
      if (current._count.products) throw new BrandCommandError("BRAND_IN_USE");
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "deleted", module: "catalog", recordType: "brand", recordId: current.id, beforeJson: { id: current.publicId, name: current.name, status: current.status } as unknown as Prisma.InputJsonValue } });
      await tx.brand.delete({ where: { id: current.id } });
      const result = { deleted: true, id: current.publicId };
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "DELETE", routeKey, requestHash: hash, responseStatus: 200, responseJson: result as unknown as Prisma.InputJsonValue, expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS) } });
      return { data: result, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isForeignKey(error)) throw new BrandCommandError("BRAND_IN_USE");
    if (isUnique(error)) {
      const replay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (replay) { const result = checkReplay(replay, hash); if (result) return result; }
      throw new BrandCommandError("CONCURRENT_REQUEST");
    }
    throw error;
  }
}

function isForeignKey(error: unknown): boolean { return typeof error === "object" && error !== null && "code" in error && error.code === "P2003"; }
function isUnique(error: unknown): boolean { return typeof error === "object" && error !== null && "code" in error && error.code === "P2002"; }
