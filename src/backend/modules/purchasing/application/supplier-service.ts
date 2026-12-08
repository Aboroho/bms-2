import "server-only";
import { createHash } from "node:crypto";
import type { Prisma, RecordStatus } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";

const TTL = 48 * 60 * 60 * 1000;
const fingerprint = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
const json = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)) as Prisma.InputJsonValue;
export class SupplierCommandError extends Error { constructor(readonly reason: string) { super(reason); this.name = "SupplierCommandError"; } }
type SupplierInput = { name: string; contactPerson?: string | null; phone?: string | null; email?: string | null; address?: string | null; note?: string | null; status?: RecordStatus };
const select = { id: true, publicId: true, name: true, phone: true, email: true, address: true, notes: true, status: true, version: true, createdAt: true, updatedAt: true, _count: { select: { purchases: true } } } satisfies Prisma.SupplierSelect;
function present(row: Prisma.SupplierGetPayload<{ select: typeof select }>) { return { id: row.publicId, name: row.name, phone: row.phone, email: row.email, address: row.address, note: row.notes, status: row.status, version: row.version, purchaseCount: row._count.purchases, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt?.toISOString() ?? null }; }
async function getActor(actorPublicId: string) { const actor = await getDatabase().user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } }); if (!actor || actor.status !== "active") throw new SupplierCommandError("ACTOR_NOT_FOUND"); return actor; }
async function replay(tx: Prisma.TransactionClient, key: string, hash: string) { const row = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } }); if (!row) return null; if (row.expiresAt <= new Date()) { await tx.idempotencyRecord.delete({ where: { idempotencyKey: key } }); return null; } if (row.requestHash !== hash) throw new SupplierCommandError("IDEMPOTENCY_KEY_REUSED"); return { data: row.responseJson, status: row.responseStatus, replayed: true }; }
async function save(tx: Prisma.TransactionClient, userId: bigint, key: string, method: string, routeKey: string, requestHash: string, response: unknown, status: number) { await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId, httpMethod: method, routeKey, requestHash, responseStatus: status, responseJson: json(response), expiresAt: new Date(Date.now() + TTL) } }); }
const keyFor = (actor: bigint, route: string, method: string, key: string) => createHash("sha256").update(`${actor}:${method}:${route}:${key}`).digest("hex");

export async function listSuppliers(input: { search?: string; status?: RecordStatus; page: number; perPage: number }) {
  const db = getDatabase(), where: Prisma.SupplierWhereInput = { ...(input.status ? { status: input.status } : {}), ...(input.search?.trim() ? { OR: [{ name: { contains: input.search.trim() } }, { phone: { contains: input.search.trim() } }, { email: { contains: input.search.trim() } }] } : {}) };
  const [rows, total] = await db.$transaction([db.supplier.findMany({ where, select, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (input.page - 1) * input.perPage, take: input.perPage }), db.supplier.count({ where })]);
  return { data: rows.map(present), meta: { page: input.page, perPage: input.perPage, totalItems: total, totalPages: Math.ceil(total / input.perPage) } };
}
export async function getSupplier(supplierPublicId: string) {
  const row = await getDatabase().supplier.findUnique({ where: { publicId: supplierPublicId }, select }); if (!row) throw new SupplierCommandError("SUPPLIER_NOT_FOUND");
  const recentPurchases = await getDatabase().purchase.findMany({ where: { supplierId: row.id }, orderBy: { createdAt: "desc" }, take: 10, select: { publicId: true, purchaseNumber: true, status: true, createdAt: true, orderedTotal: true } });
  return { supplier: present(row), recentPurchases: recentPurchases.map((purchase) => ({ id: purchase.publicId, purchaseNumber: purchase.purchaseNumber, status: purchase.status, createdAt: purchase.createdAt.toISOString(), totalCost: purchase.orderedTotal.toFixed(2) })) };
}
export async function createSupplier(input: SupplierInput, actorPublicId: string, clientKey: string) {
  const db = getDatabase(), actor = await getActor(actorPublicId), routeKey = "/api/v1/suppliers", requestHash = fingerprint(input), idempotencyKey = keyFor(actor.id, routeKey, "POST", clientKey);
  const name = input.name.trim(); if (!name || name.length > 160) throw new SupplierCommandError("INVALID_SUPPLIER");
  const email = input.email?.trim().toLowerCase() || null;
  try { return await db.$transaction(async (tx) => {
    const prior = await replay(tx, idempotencyKey, requestHash); if (prior) return prior;
    const duplicate = await tx.supplier.findFirst({ where: { name: { equals: name } }, select: { id: true } }); if (duplicate) throw new SupplierCommandError("NAME_CONFLICT");
    const row = await tx.supplier.create({ data: { publicId: createPublicId(), name, phone: input.phone?.trim() || null, email, address: input.address?.trim() || null, notes: input.note?.trim() || null, status: input.status ?? "active", createdById: actor.id }, select });
    const response = { supplier: present(row) }; await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "created", module: "purchasing", recordType: "supplier", recordId: row.id, afterJson: json(response) } });
    await save(tx, actor.id, idempotencyKey, "POST", routeKey, requestHash, response, 201); return { data: response, status: 201, replayed: false };
  }, { maxWait: 10_000, timeout: 30_000 }); } catch (error) { if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new SupplierCommandError("NAME_CONFLICT"); throw error; }
}
export async function updateSupplier(supplierPublicId: string, input: SupplierInput & { version: number }, actorPublicId: string, clientKey: string) {
  const db = getDatabase(), actor = await getActor(actorPublicId), routeKey = `/api/v1/suppliers/${supplierPublicId}`, requestHash = fingerprint(input), idempotencyKey = keyFor(actor.id, routeKey, "PATCH", clientKey);
  const name = input.name.trim(); if (!name || name.length > 160) throw new SupplierCommandError("INVALID_SUPPLIER");
  try { return await db.$transaction(async (tx) => {
    const prior = await replay(tx, idempotencyKey, requestHash); if (prior) return prior;
    const current = await tx.supplier.findUnique({ where: { publicId: supplierPublicId }, select }); if (!current) throw new SupplierCommandError("SUPPLIER_NOT_FOUND");
    if (current.version !== input.version) throw new SupplierCommandError("VERSION_CONFLICT");
    if (current.status === "archived") throw new SupplierCommandError("SUPPLIER_ARCHIVED");
    const duplicate = await tx.supplier.findFirst({ where: { id: { not: current.id }, name: { equals: name } }, select: { id: true } }); if (duplicate) throw new SupplierCommandError("NAME_CONFLICT");
    const result = await tx.supplier.updateMany({ where: { id: current.id, version: input.version }, data: { name, phone: input.phone?.trim() || null, email: input.email?.trim().toLowerCase() || null, address: input.address?.trim() || null, notes: input.note?.trim() || null, status: input.status ?? current.status, updatedById: actor.id, version: { increment: 1 } } });
    if (result.count !== 1) throw new SupplierCommandError("VERSION_CONFLICT");
    const after = await tx.supplier.findUniqueOrThrow({ where: { id: current.id }, select }); const response = { supplier: present(after) };
    await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "updated", module: "purchasing", recordType: "supplier", recordId: current.id, beforeJson: json(present(current)), afterJson: json(response) } });
    await save(tx, actor.id, idempotencyKey, "PATCH", routeKey, requestHash, response, 200); return { data: response, status: 200, replayed: false };
  }, { maxWait: 10_000, timeout: 30_000 }); } catch (error) { if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new SupplierCommandError("NAME_CONFLICT"); throw error; }
}
export async function archiveSupplier(supplierPublicId: string, input: { version: number }, actorPublicId: string, clientKey: string) {
  const db = getDatabase(), actor = await getActor(actorPublicId), routeKey = `/api/v1/suppliers/${supplierPublicId}/archive`, requestHash = fingerprint(input), idempotencyKey = keyFor(actor.id, routeKey, "POST", clientKey);
  return db.$transaction(async (tx) => {
    const prior = await replay(tx, idempotencyKey, requestHash); if (prior) return prior;
    const current = await tx.supplier.findUnique({ where: { publicId: supplierPublicId }, select }); if (!current) throw new SupplierCommandError("SUPPLIER_NOT_FOUND");
    if (current.version !== input.version) throw new SupplierCommandError("VERSION_CONFLICT");
    const changed = await tx.supplier.updateMany({ where: { id: current.id, version: input.version }, data: { status: "archived", updatedById: actor.id, version: { increment: 1 } } }); if (!changed.count) throw new SupplierCommandError("VERSION_CONFLICT");
    const after = await tx.supplier.findUniqueOrThrow({ where: { id: current.id }, select }), response = { supplier: present(after) };
    await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "archived", module: "purchasing", recordType: "supplier", recordId: current.id, beforeJson: json(present(current)), afterJson: json(response) } });
    await save(tx, actor.id, idempotencyKey, "POST", routeKey, requestHash, response, 200); return { data: response, status: 200, replayed: false };
  }, { maxWait: 10_000, timeout: 30_000 });
}
export async function deleteSupplier(supplierPublicId: string, input: { version: number }, actorPublicId: string, clientKey: string) {
  const db = getDatabase(), actor = await getActor(actorPublicId), routeKey = `/api/v1/suppliers/${supplierPublicId}`, requestHash = fingerprint(input), idempotencyKey = keyFor(actor.id, routeKey, "DELETE", clientKey);
  return db.$transaction(async (tx) => {
    const prior = await replay(tx, idempotencyKey, requestHash); if (prior) return prior;
    const current = await tx.supplier.findUnique({ where: { publicId: supplierPublicId }, select }); if (!current) throw new SupplierCommandError("SUPPLIER_NOT_FOUND");
    if (current.version !== input.version) throw new SupplierCommandError("VERSION_CONFLICT");
    if (current._count.purchases > 0) throw new SupplierCommandError("SUPPLIER_IN_USE");
    await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "deleted", module: "purchasing", recordType: "supplier", recordId: current.id, beforeJson: json(present(current)) } });
    await tx.supplier.delete({ where: { id: current.id } }); const response = { deleted: true, id: current.publicId };
    await save(tx, actor.id, idempotencyKey, "DELETE", routeKey, requestHash, response, 200); return { data: response, status: 200, replayed: false };
  }, { maxWait: 10_000, timeout: 30_000 });
}
