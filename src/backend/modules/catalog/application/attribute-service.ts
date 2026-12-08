import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";

const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;
type Status = "active" | "inactive";
export class AttributeCommandError extends Error {
  constructor(readonly reason: "ACTOR_UNAVAILABLE" | "ATTRIBUTE_NOT_FOUND" | "VALUE_NOT_FOUND" | "VERSION_CONFLICT" | "CODE_CONFLICT" | "VALUE_CONFLICT" | "SKU_CODE_CONFLICT" | "COLOR_ATTRIBUTE_ONLY" | "IDEMPOTENCY_REUSED" | "ATTRIBUTE_IN_USE" | "VALUE_IN_USE" | "CONCURRENT_REQUEST") {
    super(reason); this.name = "AttributeCommandError";
  }
}
function codeFor(name: string) { return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 100) || "attribute"; }
function idKey(actorId: bigint, routeKey: string, key: string) { return createHash("sha256").update(`${actorId}:${routeKey}:${key}`).digest("hex"); }
function replay(record: { requestHash: string; responseJson: Prisma.JsonValue; responseStatus: number; expiresAt: Date }, hash: string) {
  if (record.expiresAt <= new Date()) return null;
  if (record.requestHash !== hash) throw new AttributeCommandError("IDEMPOTENCY_REUSED");
  return { data: record.responseJson, status: record.responseStatus, replayed: true };
}
function uniqueConflict(error: unknown) { return typeof error === "object" && error !== null && "code" in error && error.code === "P2002"; }
function foreignKeyConflict(error: unknown) { return typeof error === "object" && error !== null && "code" in error && error.code === "P2003"; }

export async function listAttributes() {
  const rows = await getDatabase().attribute.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      publicId: true, name: true, code: true, status: true, sortOrder: true, version: true,
      _count: { select: { variantValues: true } },
      values: { orderBy: [{ sortOrder: "asc" }, { value: "asc" }], select: { publicId: true, value: true, skuCode: true, colourHex: true, sortOrder: true, status: true, version: true, _count: { select: { variantValues: true } } } },
    },
  });
  return rows.map((attribute) => ({
    id: attribute.publicId, name: attribute.name, code: attribute.code, status: attribute.status,
    sortOrder: attribute.sortOrder, version: attribute.version, variantCount: attribute._count.variantValues,
    values: attribute.values.map((value) => ({ id: value.publicId, value: value.value, skuCode: value.skuCode, colourHex: value.colourHex, sortOrder: value.sortOrder, status: value.status, version: value.version, variantCount: value._count.variantValues })),
  }));
}

export async function createAttribute(input: { name: string; status: Status }, actorPublicId: string, clientKey: string) {
  const db = getDatabase(); const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new AttributeCommandError("ACTOR_UNAVAILABLE");
  const routeKey = "POST:/api/v1/catalog/attributes"; const key = idKey(actor.id, routeKey, clientKey); const hash = createHash("sha256").update(canonicalJson(input)).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) { const prior = replay(existing, hash); if (prior) return prior; }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date(); const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) { const prior = replay(stored, hash); if (prior) return prior; await tx.idempotencyRecord.delete({ where: { id: stored.id } }); }
      const code = codeFor(input.name);
      if (await tx.attribute.findUnique({ where: { code }, select: { id: true } })) throw new AttributeCommandError("CODE_CONFLICT");
      const created = await tx.attribute.create({ data: { publicId: createPublicId(), name: input.name, code, status: input.status, sortOrder: 0 }, select: { id: true, publicId: true, name: true, code: true, status: true, sortOrder: true, version: true } });
      const attribute = { id: created.publicId, name: created.name, code: created.code, status: created.status, sortOrder: created.sortOrder, version: created.version, variantCount: 0, values: [] };
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "created", module: "catalog", recordType: "attribute", recordId: created.id, afterJson: attribute as unknown as Prisma.InputJsonValue } });
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "POST", routeKey, requestHash: hash, responseStatus: 201, responseJson: attribute as unknown as Prisma.InputJsonValue, expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS) } });
      return { data: { attribute }, status: 201, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (uniqueConflict(error)) { const stored = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } }); if (stored) { const prior = replay(stored, hash); if (prior) return prior; } throw new AttributeCommandError("CODE_CONFLICT"); }
    throw error;
  }
}

export async function updateAttribute(attributePublicId: string, input: { version: number; name: string; status: Status }, actorPublicId: string, clientKey: string) {
  const db = getDatabase(); const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new AttributeCommandError("ACTOR_UNAVAILABLE");
  const routeKey = `PATCH:/api/v1/catalog/attributes/${attributePublicId}`; const key = idKey(actor.id, routeKey, clientKey); const hash = createHash("sha256").update(canonicalJson({ attributePublicId, input })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) { const prior = replay(existing, hash); if (prior) return prior; }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date(); const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) { const prior = replay(stored, hash); if (prior) return prior; await tx.idempotencyRecord.delete({ where: { id: stored.id } }); }
      const current = await tx.attribute.findUnique({ where: { publicId: attributePublicId }, select: { id: true, publicId: true, name: true, code: true, status: true, sortOrder: true, version: true, _count: { select: { variantValues: true } } } });
      if (!current) throw new AttributeCommandError("ATTRIBUTE_NOT_FOUND");
      if (current.version !== input.version) throw new AttributeCommandError("VERSION_CONFLICT");
      const code = codeFor(input.name);
      if (code !== current.code && await tx.attribute.findFirst({ where: { code, id: { not: current.id } }, select: { id: true } })) throw new AttributeCommandError("CODE_CONFLICT");
      const changed = await tx.attribute.updateMany({ where: { id: current.id, version: input.version }, data: { name: input.name, code, status: input.status, version: { increment: 1 } } });
      if (changed.count !== 1) throw new AttributeCommandError("VERSION_CONFLICT");
      const attribute = { id: current.publicId, name: input.name, code, status: input.status, sortOrder: current.sortOrder, version: input.version + 1, variantCount: current._count.variantValues };
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "updated", module: "catalog", recordType: "attribute", recordId: current.id, beforeJson: { name: current.name, code: current.code, status: current.status, version: current.version } as unknown as Prisma.InputJsonValue, afterJson: attribute as unknown as Prisma.InputJsonValue } });
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "PATCH", routeKey, requestHash: hash, responseStatus: 200, responseJson: attribute as unknown as Prisma.InputJsonValue, expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS) } });
      return { data: { attribute }, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (uniqueConflict(error)) { const stored = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } }); if (stored) { const prior = replay(stored, hash); if (prior) return prior; } throw new AttributeCommandError("CODE_CONFLICT"); }
    throw error;
  }
}

export async function deleteAttribute(attributePublicId: string, actorPublicId: string, clientKey: string) {
  const db = getDatabase(); const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new AttributeCommandError("ACTOR_UNAVAILABLE");
  const routeKey = `DELETE:/api/v1/catalog/attributes/${attributePublicId}`; const key = idKey(actor.id, routeKey, clientKey); const hash = createHash("sha256").update(canonicalJson({ attributePublicId })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) { const prior = replay(existing, hash); if (prior) return prior; }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date(); const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) { const prior = replay(stored, hash); if (prior) return prior; await tx.idempotencyRecord.delete({ where: { id: stored.id } }); }
      const current = await tx.attribute.findUnique({ where: { publicId: attributePublicId }, select: { id: true, publicId: true, name: true, code: true, status: true, _count: { select: { variantValues: true } } } });
      if (!current) throw new AttributeCommandError("ATTRIBUTE_NOT_FOUND");
      if (current._count.variantValues > 0) throw new AttributeCommandError("ATTRIBUTE_IN_USE");
      const values = await tx.attributeValue.findMany({ where: { attributeId: current.id }, select: { id: true, publicId: true, value: true, skuCode: true, colourHex: true, status: true } });
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "deleted", module: "catalog", recordType: "attribute", recordId: current.id, beforeJson: { id: current.publicId, name: current.name, code: current.code, status: current.status, values } as unknown as Prisma.InputJsonValue } });
      await tx.attributeValue.deleteMany({ where: { attributeId: current.id } });
      await tx.attribute.delete({ where: { id: current.id } });
      const result = { deleted: true, id: current.publicId };
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "DELETE", routeKey, requestHash: hash, responseStatus: 200, responseJson: result as unknown as Prisma.InputJsonValue, expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS) } });
      return { data: result, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (foreignKeyConflict(error)) throw new AttributeCommandError("ATTRIBUTE_IN_USE");
    if (uniqueConflict(error)) { const stored = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } }); if (stored) { const prior = replay(stored, hash); if (prior) return prior; } throw new AttributeCommandError("CONCURRENT_REQUEST"); }
    throw error;
  }
}

export async function createAttributeValue(attributePublicId: string, input: { value: string; skuCode: string | null; colourHex: string | null; sortOrder: number; status: Status }, actorPublicId: string, clientKey: string) {
  const db = getDatabase(); const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new AttributeCommandError("ACTOR_UNAVAILABLE");
  const routeKey = `POST:/api/v1/catalog/attributes/${attributePublicId}/values`; const key = idKey(actor.id, routeKey, clientKey); const hash = createHash("sha256").update(canonicalJson({ attributePublicId, input })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) { const prior = replay(existing, hash); if (prior) return prior; }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date(); const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) { const prior = replay(stored, hash); if (prior) return prior; await tx.idempotencyRecord.delete({ where: { id: stored.id } }); }
      const attribute = await tx.attribute.findUnique({ where: { publicId: attributePublicId }, select: { id: true, publicId: true, name: true } });
      if (!attribute) throw new AttributeCommandError("ATTRIBUTE_NOT_FOUND");
      if (input.colourHex && attribute.name.toLowerCase() !== "color") throw new AttributeCommandError("COLOR_ATTRIBUTE_ONLY");
      const created = await tx.attributeValue.create({ data: { publicId: createPublicId(), attributeId: attribute.id, value: input.value, skuCode: input.skuCode, colourHex: input.colourHex, sortOrder: input.sortOrder, status: input.status }, select: { id: true, publicId: true, value: true, skuCode: true, colourHex: true, sortOrder: true, status: true, version: true } });
      const value = { id: created.publicId, attributeId: attribute.publicId, value: created.value, skuCode: created.skuCode, colourHex: created.colourHex, sortOrder: created.sortOrder, status: created.status, version: created.version, variantCount: 0 };
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "created", module: "catalog", recordType: "attribute_value", recordId: created.id, afterJson: value as unknown as Prisma.InputJsonValue } });
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "POST", routeKey, requestHash: hash, responseStatus: 201, responseJson: value as unknown as Prisma.InputJsonValue, expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS) } });
      return { data: { value }, status: 201, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (uniqueConflict(error)) { const stored = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } }); if (stored) { const prior = replay(stored, hash); if (prior) return prior; } throw new AttributeCommandError("VALUE_CONFLICT"); }
    throw error;
  }
}

export async function updateAttributeValue(attributePublicId: string, valuePublicId: string, input: { version: number; value: string; skuCode: string | null; colourHex: string | null; sortOrder: number; status: Status }, actorPublicId: string, clientKey: string) {
  const db = getDatabase(); const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new AttributeCommandError("ACTOR_UNAVAILABLE");
  const routeKey = `PATCH:/api/v1/catalog/attributes/${attributePublicId}/values/${valuePublicId}`; const key = idKey(actor.id, routeKey, clientKey); const hash = createHash("sha256").update(canonicalJson({ attributePublicId, valuePublicId, input })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) { const prior = replay(existing, hash); if (prior) return prior; }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date(); const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) { const prior = replay(stored, hash); if (prior) return prior; await tx.idempotencyRecord.delete({ where: { id: stored.id } }); }
      const attribute = await tx.attribute.findUnique({ where: { publicId: attributePublicId }, select: { id: true, publicId: true, name: true } });
      if (!attribute) throw new AttributeCommandError("ATTRIBUTE_NOT_FOUND");
      if (input.colourHex && attribute.name.toLowerCase() !== "color") throw new AttributeCommandError("COLOR_ATTRIBUTE_ONLY");
      const current = await tx.attributeValue.findUnique({ where: { publicId: valuePublicId }, select: { id: true, publicId: true, attributeId: true, value: true, skuCode: true, colourHex: true, sortOrder: true, status: true, version: true, _count: { select: { variantValues: true } } } });
      if (!current || current.attributeId !== attribute.id) throw new AttributeCommandError("VALUE_NOT_FOUND");
      if (current.version !== input.version) throw new AttributeCommandError("VERSION_CONFLICT");
      const changed = await tx.attributeValue.updateMany({ where: { id: current.id, version: input.version }, data: { value: input.value, skuCode: input.skuCode, colourHex: input.colourHex, sortOrder: input.sortOrder, status: input.status, version: { increment: 1 } } });
      if (changed.count !== 1) throw new AttributeCommandError("VERSION_CONFLICT");
      const value = { id: current.publicId, attributeId: attribute.publicId, value: input.value, skuCode: input.skuCode, colourHex: input.colourHex, sortOrder: input.sortOrder, status: input.status, version: input.version + 1, variantCount: current._count.variantValues };
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "updated", module: "catalog", recordType: "attribute_value", recordId: current.id, beforeJson: { value: current.value, skuCode: current.skuCode, colourHex: current.colourHex, sortOrder: current.sortOrder, status: current.status, version: current.version } as unknown as Prisma.InputJsonValue, afterJson: value as unknown as Prisma.InputJsonValue } });
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "PATCH", routeKey, requestHash: hash, responseStatus: 200, responseJson: value as unknown as Prisma.InputJsonValue, expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS) } });
      return { data: { value }, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (uniqueConflict(error)) { const stored = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } }); if (stored) { const prior = replay(stored, hash); if (prior) return prior; } throw new AttributeCommandError("VALUE_CONFLICT"); }
    throw error;
  }
}

export async function deleteAttributeValue(attributePublicId: string, valuePublicId: string, actorPublicId: string, clientKey: string) {
  const db = getDatabase(); const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new AttributeCommandError("ACTOR_UNAVAILABLE");
  const routeKey = `DELETE:/api/v1/catalog/attributes/${attributePublicId}/values/${valuePublicId}`; const key = idKey(actor.id, routeKey, clientKey); const hash = createHash("sha256").update(canonicalJson({ attributePublicId, valuePublicId })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) { const prior = replay(existing, hash); if (prior) return prior; }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date(); const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) { const prior = replay(stored, hash); if (prior) return prior; await tx.idempotencyRecord.delete({ where: { id: stored.id } }); }
      const attribute = await tx.attribute.findUnique({ where: { publicId: attributePublicId }, select: { id: true } });
      if (!attribute) throw new AttributeCommandError("ATTRIBUTE_NOT_FOUND");
      const current = await tx.attributeValue.findUnique({ where: { publicId: valuePublicId }, select: { id: true, publicId: true, attributeId: true, value: true, skuCode: true, colourHex: true, status: true, _count: { select: { variantValues: true } } } });
      if (!current || current.attributeId !== attribute.id) throw new AttributeCommandError("VALUE_NOT_FOUND");
      if (current._count.variantValues > 0) throw new AttributeCommandError("VALUE_IN_USE");
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "deleted", module: "catalog", recordType: "attribute_value", recordId: current.id, beforeJson: { id: current.publicId, value: current.value, skuCode: current.skuCode, colourHex: current.colourHex, status: current.status } as unknown as Prisma.InputJsonValue } });
      await tx.attributeValue.delete({ where: { id: current.id } });
      const result = { deleted: true, id: current.publicId };
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "DELETE", routeKey, requestHash: hash, responseStatus: 200, responseJson: result as unknown as Prisma.InputJsonValue, expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS) } });
      return { data: result, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (foreignKeyConflict(error)) throw new AttributeCommandError("VALUE_IN_USE");
    if (uniqueConflict(error)) { const stored = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } }); if (stored) { const prior = replay(stored, hash); if (prior) return prior; } throw new AttributeCommandError("CONCURRENT_REQUEST"); }
    throw error;
  }
}
