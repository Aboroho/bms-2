import "server-only";
import { createHash } from "node:crypto";
import type { Prisma, TransferStatus } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { createPublicId } from "@/backend/shared/domain/public-id";

const TTL = 48 * 60 * 60 * 1000;
const hash = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
const keyFor = (actor: bigint, route: string, key: string) => createHash("sha256").update(`${actor}:${route}:${key}`).digest("hex");
const json = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)) as Prisma.InputJsonValue;
export class TransferCommandError extends Error { constructor(readonly reason: string, readonly details?: unknown) { super(reason); this.name = "TransferCommandError"; } }
type LineInput = { variantId: string; quantity: number };

async function actor(db: ReturnType<typeof getDatabase>, actorPublicId: string) { const user = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } }); if (!user || user.status !== "active") throw new TransferCommandError("ACTOR_NOT_FOUND"); return user; }
async function replay(tx: Prisma.TransactionClient, key: string, requestHash: string) { const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } }); if (!stored) return null; if (stored.expiresAt <= new Date()) { await tx.idempotencyRecord.delete({ where: { idempotencyKey: key } }); return null; } if (stored.requestHash !== requestHash) throw new TransferCommandError("IDEMPOTENCY_KEY_REUSED"); return { data: stored.responseJson, status: stored.responseStatus, replayed: true }; }
async function saveReplay(tx: Prisma.TransactionClient, actorId: bigint, key: string, method: string, route: string, requestHash: string, response: unknown, status: number) { await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actorId, httpMethod: method, routeKey: route, requestHash, responseStatus: status, responseJson: json(response), expiresAt: new Date(Date.now() + TTL) } }); }
const transferSelect = { id: true, publicId: true, transferNumber: true, status: true, note: true, version: true, createdAt: true, sentAt: true, receivedAt: true, cancelledAt: true, sourceStore: { select: { publicId: true, name: true } }, destinationStore: { select: { publicId: true, name: true } }, lines: { select: { id: true, quantitySent: true, quantityReceived: true, unitAverageCostSnapshot: true, variant: { select: { publicId: true, sku: true, product: { select: { title: true } } } } } } } satisfies Prisma.TransferSelect;
function present(row: Prisma.TransferGetPayload<{ select: typeof transferSelect }>) { return { id: row.publicId, transferNumber: row.transferNumber, status: row.status, note: row.note, version: row.version, sourceStore: row.sourceStore, destinationStore: row.destinationStore, createdAt: row.createdAt.toISOString(), sentAt: row.sentAt?.toISOString() ?? null, receivedAt: row.receivedAt?.toISOString() ?? null, cancelledAt: row.cancelledAt?.toISOString() ?? null, lines: row.lines.map((line) => ({ variantId: line.variant.publicId, sku: line.variant.sku, product: line.variant.product.title, quantitySent: line.quantitySent, quantityReceived: line.quantityReceived })) }; }

export async function createTransfer(input: { sourceStoreId: string; destinationStoreId: string; note?: string | null; lines: LineInput[] }, actorPublicId: string, clientKey: string) {
  const db = getDatabase(), user = await actor(db, actorPublicId); const route = "/api/v1/transfers", requestHash = hash(input), key = keyFor(user.id, route, clientKey);
  if (input.sourceStoreId === input.destinationStoreId) throw new TransferCommandError("SAME_STORE");
  if (!input.lines.length || input.lines.length > 200 || input.lines.some((line) => !Number.isSafeInteger(line.quantity) || line.quantity < 1) || new Set(input.lines.map((line) => line.variantId)).size !== input.lines.length) throw new TransferCommandError("INVALID_LINES");
  if (input.note && input.note.length > 500) throw new TransferCommandError("INVALID_NOTE");
  return db.$transaction(async (tx) => {
    const prior = await replay(tx, key, requestHash); if (prior) return prior;
    const [source, destination] = await Promise.all([tx.store.findUnique({ where: { publicId: input.sourceStoreId }, select: { id: true, publicId: true, status: true } }), tx.store.findUnique({ where: { publicId: input.destinationStoreId }, select: { id: true, publicId: true, status: true } })]);
    if (!source || source.status !== "active" || !destination || destination.status !== "active") throw new TransferCommandError("STORE_NOT_FOUND");
    const variants = await tx.productVariant.findMany({ where: { publicId: { in: input.lines.map((line) => line.variantId) }, status: "active", product: { status: "active" } }, select: { id: true, publicId: true } });
    if (variants.length !== input.lines.length) throw new TransferCommandError("VARIANT_NOT_FOUND");
    const byPublicId = new Map(variants.map((variant) => [variant.publicId, variant.id]));
    const sequence = await tx.documentSequence.upsert({ where: { documentType: "transfer" }, create: { documentType: "transfer", prefix: "TRF", nextNumber: BigInt(2), paddingLength: 6 }, update: { nextNumber: { increment: 1 } } });
    const number = `TRF-${(Number(sequence.nextNumber) - 1).toString().padStart(sequence.paddingLength, "0")}`;
    const transfer = await tx.transfer.create({ data: { publicId: createPublicId(), transferNumber: number, sourceStoreId: source.id, destinationStoreId: destination.id, note: input.note?.trim() || null, createdById: user.id, lines: { create: input.lines.map((line) => ({ variantId: byPublicId.get(line.variantId)!, quantitySent: line.quantity })) } }, select: transferSelect });
    await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: user.id, action: "created", module: "inventory", recordType: "transfer", recordId: transfer.id, afterJson: json(present(transfer)) } });
    const response = { transfer: present(transfer) }; await saveReplay(tx, user.id, key, "POST", route, requestHash, response, 201); return { data: response, status: 201, replayed: false };
  }, { maxWait: 10_000, timeout: 30_000 });
}

export async function getTransfer(transferPublicId: string) {
  const db = getDatabase(), transfer = await db.transfer.findUnique({ where: { publicId: transferPublicId }, select: transferSelect });
  if (!transfer) throw new TransferCommandError("TRANSFER_NOT_FOUND");
  const timeline = await db.activityLog.findMany({ where: { module: "inventory", recordType: "transfer", recordId: transfer.id }, orderBy: { createdAt: "asc" }, select: { action: true, createdAt: true, actor: { select: { publicId: true, name: true } } } });
  return { transfer: present(transfer), timeline: timeline.map((entry) => ({ action: entry.action, actor: entry.actor ? { id: entry.actor.publicId, name: entry.actor.name } : null, createdAt: entry.createdAt.toISOString() })) };
}

export async function listTransfers(input: { storeId?: string; storeIds?: string[]; status?: TransferStatus; page: number; perPage: number }) {
  const db = getDatabase(), where: Prisma.TransferWhereInput = { ...(input.status ? { status: input.status } : {}), ...(input.storeId ? { OR: [{ sourceStore: { publicId: input.storeId } }, { destinationStore: { publicId: input.storeId } }] } : input.storeIds ? { OR: [{ sourceStore: { publicId: { in: input.storeIds } } }, { destinationStore: { publicId: { in: input.storeIds } } }] } : {}) };
  const [rows, total] = await db.$transaction([db.transfer.findMany({ where, select: transferSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (input.page - 1) * input.perPage, take: input.perPage }), db.transfer.count({ where })]);
  return { data: rows.map(present), meta: { page: input.page, perPage: input.perPage, totalItems: total, totalPages: Math.ceil(total / input.perPage) } };
}

export async function transitionTransfer(transferPublicId: string, action: "confirm" | "receive" | "cancel", input: { version: number; confirmation?: boolean; receivedAt?: string; note?: string | null; cancellationReason?: string | null }, actorPublicId: string, clientKey: string) {
  const db = getDatabase(), user = await actor(db, actorPublicId), route = `/api/v1/transfers/${transferPublicId}/${action}`, requestHash = hash(input), key = keyFor(user.id, route, clientKey);
  return db.$transaction(async (tx) => {
    const prior = await replay(tx, key, requestHash); if (prior) return prior;
    const current = await tx.transfer.findUnique({ where: { publicId: transferPublicId }, select: { id: true, publicId: true, transferNumber: true, status: true, version: true, sourceStoreId: true, destinationStoreId: true, sourceStore: { select: { publicId: true } }, destinationStore: { select: { publicId: true } }, lines: { select: { id: true, variantId: true, quantitySent: true, variant: { select: { publicId: true, sku: true, averageCost: true } } } } } });
    if (!current) throw new TransferCommandError("TRANSFER_NOT_FOUND");
    if (current.version !== input.version) throw new TransferCommandError("VERSION_CONFLICT");
    if (action === "cancel") {
      if (current.status !== "draft") throw new TransferCommandError("INVALID_STATUS");
      const result = await tx.transfer.updateMany({ where: { id: current.id, version: input.version, status: "draft" }, data: { status: "cancelled", cancelledAt: new Date(), cancelledById: user.id, cancellationReason: input.cancellationReason?.trim() || null, version: { increment: 1 } } });
      if (result.count !== 1) throw new TransferCommandError("VERSION_CONFLICT");
    } else if (action === "confirm") {
      if (current.status !== "draft" || input.confirmation !== true) throw new TransferCommandError("INVALID_STATUS");
      const shortages: Array<{ variantId: string; sku: string; required: number; available: number }> = [];
      const sourceBalances = [] as Array<{ line: typeof current.lines[number]; balance: NonNullable<Awaited<ReturnType<typeof tx.inventoryBalance.findUnique>>> }>;
      for (const line of current.lines) {
        const balance = await tx.inventoryBalance.findUnique({ where: { storeId_variantId: { storeId: current.sourceStoreId, variantId: line.variantId } } });
        const available = balance ? balance.onHand - balance.reserved : 0;
        if (!balance || available < line.quantitySent) shortages.push({ variantId: line.variant.publicId, sku: line.variant.sku, required: line.quantitySent, available }); else sourceBalances.push({ line, balance });
      }
      if (shortages.length) throw new TransferCommandError("INSUFFICIENT_AVAILABLE_STOCK", shortages);
      for (const { line, balance } of sourceBalances) {
        const updated = await tx.inventoryBalance.updateMany({ where: { id: balance.id, version: balance.version }, data: { onHand: { decrement: line.quantitySent }, inTransit: { increment: line.quantitySent }, version: { increment: 1 } } });
        if (updated.count !== 1) throw new TransferCommandError("CONCURRENT_UPDATE");
        await tx.transferLine.update({ where: { id: line.id }, data: { unitAverageCostSnapshot: line.variant.averageCost } });
        await tx.inventoryMovement.create({ data: { publicId: createPublicId(), storeId: current.sourceStoreId, variantId: line.variantId, bucket: "on_hand", movementType: "transfer_out", quantityChange: -line.quantitySent, balanceAfter: balance.onHand - line.quantitySent, referenceType: "transfer", referenceId: current.id, referenceLineId: line.id, actorUserId: user.id } });
        await tx.inventoryMovement.create({ data: { publicId: createPublicId(), storeId: current.sourceStoreId, variantId: line.variantId, bucket: "in_transit", movementType: "transfer_in", quantityChange: line.quantitySent, balanceAfter: balance.inTransit + line.quantitySent, referenceType: "transfer", referenceId: current.id, referenceLineId: line.id, actorUserId: user.id } });
      }
      const result = await tx.transfer.updateMany({ where: { id: current.id, version: input.version, status: "draft" }, data: { status: "in_transit", sentAt: new Date(), sentById: user.id, version: { increment: 1 } } });
      if (result.count !== 1) throw new TransferCommandError("VERSION_CONFLICT");
    } else {
      if (current.status !== "in_transit") throw new TransferCommandError("INVALID_STATUS");
      const receivedAt = input.receivedAt ? new Date(input.receivedAt) : new Date();
      if (Number.isNaN(receivedAt.getTime())) throw new TransferCommandError("INVALID_RECEIVED_AT");
      for (const line of current.lines) {
        const source = await tx.inventoryBalance.findUnique({ where: { storeId_variantId: { storeId: current.sourceStoreId, variantId: line.variantId } } });
        if (!source || source.inTransit < line.quantitySent) throw new TransferCommandError("TRANSIT_BALANCE_MISMATCH");
        const sourceChanged = await tx.inventoryBalance.updateMany({ where: { id: source.id, version: source.version }, data: { inTransit: { decrement: line.quantitySent }, version: { increment: 1 } } });
        if (sourceChanged.count !== 1) throw new TransferCommandError("CONCURRENT_UPDATE");
        const destination = await tx.inventoryBalance.upsert({ where: { storeId_variantId: { storeId: current.destinationStoreId, variantId: line.variantId } }, create: { storeId: current.destinationStoreId, variantId: line.variantId, onHand: line.quantitySent }, update: { onHand: { increment: line.quantitySent }, version: { increment: 1 } } });
        const afterSource = source.inTransit - line.quantitySent, afterDestination = destination.onHand;
        await tx.transferLine.update({ where: { id: line.id }, data: { quantityReceived: line.quantitySent } });
        await tx.inventoryMovement.create({ data: { publicId: createPublicId(), storeId: current.sourceStoreId, variantId: line.variantId, bucket: "in_transit", movementType: "transfer_out", quantityChange: -line.quantitySent, balanceAfter: afterSource, referenceType: "transfer", referenceId: current.id, referenceLineId: line.id, actorUserId: user.id } });
        await tx.inventoryMovement.create({ data: { publicId: createPublicId(), storeId: current.destinationStoreId, variantId: line.variantId, bucket: "on_hand", movementType: "transfer_in", quantityChange: line.quantitySent, balanceAfter: afterDestination, referenceType: "transfer", referenceId: current.id, referenceLineId: line.id, actorUserId: user.id } });
      }
      const result = await tx.transfer.updateMany({ where: { id: current.id, version: input.version, status: "in_transit" }, data: { status: "received", receivedAt, receivedById: user.id, version: { increment: 1 } } });
      if (result.count !== 1) throw new TransferCommandError("VERSION_CONFLICT");
    }
    const updated = await tx.transfer.findUniqueOrThrow({ where: { id: current.id }, select: transferSelect });
    await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: user.id, action, module: "inventory", recordType: "transfer", recordId: current.id, reason: action === "receive" ? input.note?.trim() || null : action === "cancel" ? input.cancellationReason?.trim() || null : null, beforeJson: json({ status: current.status, version: current.version }), afterJson: json(present(updated)) } });
    const response = { transfer: present(updated) }; await saveReplay(tx, user.id, key, "POST", route, requestHash, response, 200); return { data: response, status: 200, replayed: false };
  }, { maxWait: 10_000, timeout: 30_000 });
}

export async function updateTransferDraft(transferPublicId: string, input: { version: number; sourceStoreId: string; destinationStoreId: string; note?: string | null; lines: LineInput[] }, actorPublicId: string, clientKey: string) {
  const db = getDatabase(), user = await actor(db, actorPublicId), route = `/api/v1/transfers/${transferPublicId}`, requestHash = hash(input), key = keyFor(user.id, `PATCH:${route}`, clientKey);
  if (input.sourceStoreId === input.destinationStoreId) throw new TransferCommandError("SAME_STORE");
  if (!input.lines.length || input.lines.length > 200 || input.lines.some((line) => !Number.isSafeInteger(line.quantity) || line.quantity < 1) || new Set(input.lines.map((line) => line.variantId)).size !== input.lines.length) throw new TransferCommandError("INVALID_LINES");
  if (input.note && input.note.length > 500) throw new TransferCommandError("INVALID_NOTE");
  return db.$transaction(async (tx) => {
    const prior = await replay(tx, key, requestHash); if (prior) return prior;
    const current = await tx.transfer.findUnique({ where: { publicId: transferPublicId }, select: { id: true, publicId: true, version: true, status: true } });
    if (!current) throw new TransferCommandError("TRANSFER_NOT_FOUND");
    if (current.status !== "draft") throw new TransferCommandError("INVALID_STATUS");
    if (current.version !== input.version) throw new TransferCommandError("VERSION_CONFLICT");
    const [source, destination] = await Promise.all([tx.store.findUnique({ where: { publicId: input.sourceStoreId }, select: { id: true, status: true } }), tx.store.findUnique({ where: { publicId: input.destinationStoreId }, select: { id: true, status: true } })]);
    if (!source || source.status !== "active" || !destination || destination.status !== "active") throw new TransferCommandError("STORE_NOT_FOUND");
    const variants = await tx.productVariant.findMany({ where: { publicId: { in: input.lines.map((line) => line.variantId) }, status: "active", product: { status: "active" } }, select: { id: true, publicId: true } });
    if (variants.length !== input.lines.length) throw new TransferCommandError("VARIANT_NOT_FOUND");
    const updated = await tx.transfer.updateMany({ where: { id: current.id, version: input.version, status: "draft" }, data: { note: input.note?.trim() || null, version: { increment: 1 } } });
    if (updated.count !== 1) throw new TransferCommandError("VERSION_CONFLICT");
    await tx.transfer.update({ where: { id: current.id }, data: { sourceStore: { connect: { id: source.id } }, destinationStore: { connect: { id: destination.id } } } });
    await tx.transferLine.deleteMany({ where: { transferId: current.id } });
    const variantsById = new Map(variants.map((variant) => [variant.publicId, variant.id]));
    await tx.transferLine.createMany({ data: input.lines.map((line) => ({ transferId: current.id, variantId: variantsById.get(line.variantId)!, quantitySent: line.quantity })) });
    const after = await tx.transfer.findUniqueOrThrow({ where: { id: current.id }, select: transferSelect });
    await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: user.id, action: "updated", module: "inventory", recordType: "transfer", recordId: current.id, beforeJson: json({ status: current.status, version: current.version }), afterJson: json(present(after)) } });
    const response = { transfer: present(after) }; await saveReplay(tx, user.id, key, "PATCH", route, requestHash, response, 200); return { data: response, status: 200, replayed: false };
  }, { maxWait: 10_000, timeout: 30_000 });
}
