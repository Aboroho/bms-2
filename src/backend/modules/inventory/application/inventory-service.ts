import "server-only";
import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import type { Prisma } from "@/generated/prisma/client";
import type { InventoryBucket } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { createPublicId } from "@/backend/shared/domain/public-id";
const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;

export class InventoryCommandError extends Error { constructor(readonly reason: string) { super(reason); this.name = "InventoryCommandError"; } }
const fingerprint = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
const idempotencyKey = (actor: bigint, route: string, key: string) => createHash("sha256").update(`${actor}:${route}:${key}`).digest("hex");
const json = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)) as never;
const buckets = { on_hand: "onHand", damaged: "damaged" } as const;

type AdjustmentInput = { storeId: string; variantId: string; bucket: "on_hand" | "damaged"; direction: "increase" | "decrease"; quantity: number; reason: string; note?: string | null; override?: { enabled: boolean; reason?: string | null } };

export async function createAdjustment(input: AdjustmentInput, actorPublicId: string, clientKey: string) {
  const db = getDatabase(), actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new InventoryCommandError("ACTOR_NOT_FOUND");
  if (input.quantity < 1 || !Number.isSafeInteger(input.quantity)) throw new InventoryCommandError("INVALID_QUANTITY");
  if (!input.reason.trim() || input.reason.length > 60 || (input.reason === "other" && !input.note?.trim())) throw new InventoryCommandError("INVALID_REASON");
  if (input.note && input.note.length > 500) throw new InventoryCommandError("INVALID_NOTE");
  if (input.bucket === "damaged" && (input.direction !== "decrease" || input.reason !== "write_off_damaged")) throw new InventoryCommandError("INVALID_DAMAGED_ADJUSTMENT");
  if (input.override?.enabled && (!input.override.reason?.trim() || input.override.reason.length > 500)) throw new InventoryCommandError("OVERRIDE_REASON_REQUIRED");
  if (input.override?.enabled && input.bucket !== "on_hand") throw new InventoryCommandError("INVALID_OVERRIDE");
  const routeKey = "/api/v1/inventory/adjustments", hash = fingerprint(input), key = idempotencyKey(actor.id, routeKey, clientKey);
  try {
    return await db.$transaction(async (tx) => {
      const replay = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (replay) { if (replay.expiresAt > new Date()) { if (replay.requestHash !== hash) throw new InventoryCommandError("IDEMPOTENCY_KEY_REUSED"); return { data: replay.responseJson, status: replay.responseStatus, replayed: true }; } await tx.idempotencyRecord.delete({ where: { idempotencyKey: key } }); }
      const configuredReason = await tx.settingOption.findFirst({ where: { settingGroup: "adjustment_reasons", code: input.reason, isActive: true }, select: { id: true } });
      if (!configuredReason) throw new InventoryCommandError("INVALID_REASON");
      const store = await tx.store.findUnique({ where: { publicId: input.storeId }, select: { id: true, publicId: true, status: true } });
      if (!store || store.status !== "active") throw new InventoryCommandError("STORE_NOT_FOUND");
      const variant = await tx.productVariant.findUnique({ where: { publicId: input.variantId }, select: { id: true, publicId: true, status: true, product: { select: { title: true, baseSku: true } } } });
      if (!variant || variant.status !== "active") throw new InventoryCommandError("VARIANT_NOT_FOUND");
      const existing = await tx.inventoryBalance.findUnique({ where: { storeId_variantId: { storeId: store.id, variantId: variant.id } } });
      const balance = existing ?? await tx.inventoryBalance.create({ data: { storeId: store.id, variantId: variant.id } });
      const field = buckets[input.bucket]; const before = balance[field]; const change = input.direction === "increase" ? input.quantity : -input.quantity; const after = before + change;
      if (input.bucket === "on_hand" && after - balance.reserved < 0 && !input.override?.enabled) throw new InventoryCommandError("NEGATIVE_AVAILABLE");
      const overrideApplied = input.bucket === "on_hand" && after - balance.reserved < 0 && input.override?.enabled === true;
      const updated = await tx.inventoryBalance.updateMany({ where: { id: balance.id, version: balance.version }, data: { [field]: after, version: { increment: 1 } } });
      if (updated.count !== 1) throw new InventoryCommandError("CONCURRENT_UPDATE");
      const sequence = await tx.documentSequence.upsert({ where: { documentType: "inventory_adjustment" }, create: { documentType: "inventory_adjustment", prefix: "ADJ", nextNumber: BigInt(2), paddingLength: 6 }, update: { nextNumber: { increment: 1 } } });
      const number = `ADJ-${(Number(sequence.nextNumber) - 1).toString().padStart(sequence.paddingLength, "0")}`;
      const adjustment = await tx.inventoryAdjustment.create({ data: { publicId: createPublicId(), adjustmentNumber: number, storeId: store.id, reasonCode: input.reason, note: input.note?.trim() || null, createdById: actor.id, lines: { create: { variantId: variant.id, bucket: input.bucket, quantityChange: change, balanceBefore: before, balanceAfter: after, overrideApplied, overrideReason: overrideApplied ? input.override?.reason?.trim() : null } } }, select: { id: true, publicId: true, adjustmentNumber: true, createdAt: true } });
      await tx.inventoryMovement.create({ data: { publicId: createPublicId(), storeId: store.id, variantId: variant.id, bucket: input.bucket as InventoryBucket, movementType: input.bucket === "damaged" ? "damaged_write_off" : "adjustment", quantityChange: change, balanceAfter: after, referenceType: "inventory_adjustment", referenceId: adjustment.id, reasonCode: input.reason, note: input.note?.trim() || null, actorUserId: actor.id, idempotencyKey: createHash("sha256").update(`${key}:movement`).digest("hex") } });
      const response = { id: adjustment.publicId, adjustmentNumber: adjustment.adjustmentNumber, storeId: store.publicId, variantId: variant.publicId, bucket: input.bucket, quantityChange: change, reason: input.reason, overrideApplied, createdAt: adjustment.createdAt.toISOString() };
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "created", module: "inventory", recordType: "inventory_adjustment", recordId: adjustment.id, afterJson: json(response) } });
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "POST", routeKey, requestHash: hash, responseStatus: 201, responseJson: json(response), expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS) } });
      return { data: response, status: 201, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new InventoryCommandError("CONCURRENT_REQUEST");
    throw error;
  }
}

export async function getVariantStock(variantPublicId: string, storePublicId?: string) {
  const db = getDatabase(); const variant = await db.productVariant.findUnique({ where: { publicId: variantPublicId }, select: { id: true, publicId: true, lowStockThreshold: true } });
  if (!variant) throw new InventoryCommandError("VARIANT_NOT_FOUND");
  const rows = await db.inventoryBalance.findMany({ where: { variantId: variant.id, ...(storePublicId ? { store: { publicId: storePublicId } } : {}) }, select: { onHand: true, reserved: true, pendingInspection: true, damaged: true, inTransit: true, store: { select: { publicId: true, name: true } } }, orderBy: { store: { name: "asc" } } });
  if(storePublicId&&rows.length===0){const store=await db.store.findUnique({where:{publicId:storePublicId},select:{publicId:true,name:true}});if(!store)throw new InventoryCommandError("STORE_NOT_FOUND");return [{variantId:variant.publicId,storeId:store.publicId,storeName:store.name,onHand:0,reserved:0,available:0,pendingInspection:0,damaged:0,inTransit:0,inTransitScope:"store balance",lowStockThreshold:variant.lowStockThreshold,stockStatus:"out_of_stock"}];}
  return rows.map((row) => ({ variantId: variant.publicId, storeId: row.store.publicId, storeName: row.store.name, onHand: row.onHand, reserved: row.reserved, available: row.onHand - row.reserved, pendingInspection: row.pendingInspection, damaged: row.damaged, inTransit: row.inTransit, inTransitScope: "store balance", lowStockThreshold: variant.lowStockThreshold, stockStatus: row.onHand - row.reserved < 0 ? "negative" : row.onHand - row.reserved === 0 ? "out_of_stock" : variant.lowStockThreshold !== null && row.onHand - row.reserved <= variant.lowStockThreshold ? "low" : "normal" }));
}

export async function listVariantMovements(variantPublicId: string, input: { storeId?: string; bucket?: InventoryBucket; type?: string; from?: Date; to?: Date; page: number; perPage: number }) {
  const db = getDatabase(); const variant = await db.productVariant.findUnique({ where: { publicId: variantPublicId }, select: { id: true, publicId: true } });
  if (!variant) throw new InventoryCommandError("VARIANT_NOT_FOUND");
  const where = { variantId: variant.id, ...(input.storeId ? { store: { publicId: input.storeId } } : {}), ...(input.bucket ? { bucket: input.bucket } : {}), ...(input.type ? { movementType: input.type } : {}), ...(input.from || input.to ? { createdAt: { ...(input.from ? { gte: input.from } : {}), ...(input.to ? { lte: input.to } : {}) } } : {}) };
  const [rows, total] = await db.$transaction([db.inventoryMovement.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (input.page - 1) * input.perPage, take: input.perPage, select: { publicId: true, store: { select: { publicId: true } }, bucket: true, movementType: true, quantityChange: true, balanceAfter: true, referenceType: true, referenceId: true, reasonCode: true, actor: { select: { publicId: true, name: true } }, createdAt: true } }), db.inventoryMovement.count({ where })]);
  return { data: rows.map((row) => ({ id: row.publicId, variantId: variant.publicId, storeId: row.store.publicId, bucket: row.bucket, movementType: row.movementType, quantityChange: row.quantityChange, balanceAfter: row.balanceAfter, reference: { type: row.referenceType, id: row.referenceId.toString() }, reason: row.reasonCode, actor: row.actor ? { id: row.actor.publicId, name: row.actor.name } : null, createdAt: row.createdAt.toISOString() })), meta: { page: input.page, perPage: input.perPage, totalItems: total, totalPages: Math.ceil(total / input.perPage) } };
}

const adjustmentSelect = {
  publicId: true, adjustmentNumber: true, reasonCode: true, note: true, createdAt: true, createdById: true,
  store: { select: { publicId: true, name: true } },
  lines: { select: { bucket: true, quantityChange: true, balanceBefore: true, balanceAfter: true, overrideApplied: true, overrideReason: true, variant: { select: { publicId: true, sku: true, product: { select: { title: true } } } } } },
} as const;
export async function listAdjustments(input: { storeId?: string; storeIds?: string[]; page: number; perPage: number }) {
  const db = getDatabase();
  const where = { ...(input.storeId ? { store: { publicId: input.storeId } } : input.storeIds ? { store: { publicId: { in: input.storeIds } } } : {}) };
  const [rows, total] = await db.$transaction([
    db.inventoryAdjustment.findMany({ where, select: adjustmentSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (input.page - 1) * input.perPage, take: input.perPage }),
    db.inventoryAdjustment.count({ where }),
  ]);
  const actorIds = [...new Set(rows.map((row) => row.createdById).filter((id): id is bigint => id !== null))];
  const actors = actorIds.length ? await db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, publicId: true, name: true } }) : [];
  const actorMap = new Map(actors.map((actor) => [actor.id, { id: actor.publicId, name: actor.name }]));
  return { data: rows.map((row) => ({ id: row.publicId, adjustmentNumber: row.adjustmentNumber, store: row.store, reason: row.reasonCode, note: row.note, user: row.createdById ? actorMap.get(row.createdById) ?? null : null, lines: row.lines.map((line) => ({ variantId: line.variant.publicId, sku: line.variant.sku, product: line.variant.product.title, bucket: line.bucket, quantityChange: line.quantityChange, balanceBefore: line.balanceBefore, balanceAfter: line.balanceAfter, overrideApplied: line.overrideApplied, overrideReason: line.overrideReason })), createdAt: row.createdAt.toISOString() })), meta: { page: input.page, perPage: input.perPage, totalItems: total, totalPages: Math.ceil(total / input.perPage) } };
}

export async function getAdjustment(adjustmentPublicId: string) {
  const row = await getDatabase().inventoryAdjustment.findUnique({ where: { publicId: adjustmentPublicId }, select: adjustmentSelect });
  if (!row) throw new InventoryCommandError("ADJUSTMENT_NOT_FOUND");
  const actor = row.createdById ? await getDatabase().user.findUnique({ where: { id: row.createdById }, select: { publicId: true, name: true } }) : null;
  return { id: row.publicId, adjustmentNumber: row.adjustmentNumber, store: row.store, reason: row.reasonCode, note: row.note, user: actor ? { id: actor.publicId, name: actor.name } : null, lines: row.lines.map((line) => ({ variantId: line.variant.publicId, sku: line.variant.sku, product: line.variant.product.title, bucket: line.bucket, quantityChange: line.quantityChange, balanceBefore: line.balanceBefore, balanceAfter: line.balanceAfter, overrideApplied: line.overrideApplied, overrideReason: line.overrideReason })), createdAt: row.createdAt.toISOString() };
}

export async function listActiveInventoryStores() { return (await getDatabase().store.findMany({ where: { status: "active" }, select: { publicId: true } })).map((store) => store.publicId); }

async function inventoryRows(input: { storeId?: string; storeIds?: string[]; search?: string; categoryId?: string; brandId?: string }) {
  if (input.storeIds && input.storeIds.length === 0) return [];
  const db = getDatabase();
  const where: Prisma.ProductVariantWhereInput = {
    ...(input.categoryId || input.brandId ? { product: { ...(input.categoryId ? { category: { publicId: input.categoryId } } : {}), ...(input.brandId ? { brand: { publicId: input.brandId } } : {}) } } : {}),
  };
  if (input.search?.trim()) { const term = input.search.trim(); where.OR = [{ sku: { contains: term } }, { product: { title: { contains: term } } }, { product: { baseSku: { contains: term } } }]; }
  const balanceWhere = input.storeId ? { store: { publicId: input.storeId } } : input.storeIds ? { store: { publicId: { in: input.storeIds } } } : {};
  const variants = await db.productVariant.findMany({ where, select: { publicId: true, sku: true, status: true, lowStockThreshold: true, averageCost: true, product: { select: { publicId: true, title: true, baseSku: true, primaryImageUrl: true, category: { select: { publicId: true, name: true } }, brand: { select: { publicId: true, name: true } } } }, balances: { where: balanceWhere, select: { onHand: true, reserved: true, pendingInspection: true, damaged: true, inTransit: true, store: { select: { publicId: true, name: true } } } } }, orderBy: [{ product: { title: "asc" } }, { sku: "asc" }] });
  return variants.map((variant) => {
    const stores = variant.balances.map((balance) => ({ storeId: balance.store.publicId, storeName: balance.store.name, onHand: balance.onHand, reserved: balance.reserved, available: balance.onHand - balance.reserved, pendingInspection: balance.pendingInspection, damaged: balance.damaged, inTransit: balance.inTransit }));
    const totals = stores.reduce((sum, balance) => ({ onHand: sum.onHand + balance.onHand, reserved: sum.reserved + balance.reserved, available: sum.available + balance.available, pendingInspection: sum.pendingInspection + balance.pendingInspection, damaged: sum.damaged + balance.damaged, inTransit: sum.inTransit + balance.inTransit }), { onHand: 0, reserved: 0, available: 0, pendingInspection: 0, damaged: 0, inTransit: 0 });
    return { id: variant.publicId, sku: variant.sku, status: variant.status, lowStockThreshold: variant.lowStockThreshold, averageCost: variant.averageCost.toFixed(2), product: variant.product, totals, stores, stockStatus: totals.available < 0 ? "negative" : totals.available === 0 ? "out_of_stock" : variant.lowStockThreshold !== null && totals.available <= variant.lowStockThreshold ? "low" : "normal" };
  });
}

export async function listInventory(input: { storeId?: string; storeIds?: string[]; search?: string; categoryId?: string; brandId?: string; stockStatus?: string[]; page: number; perPage: number; includeCosts: boolean }) {
  let rows = await inventoryRows(input);
  if (input.stockStatus?.length) rows = rows.filter((row) => input.stockStatus!.includes(row.stockStatus));
  const totalItems = rows.length, pageRows = rows.slice((input.page - 1) * input.perPage, input.page * input.perPage);
  const data = pageRows.map((row) => { if (input.includeCosts) return row; const safe: Record<string, unknown> = { ...row }; delete safe.averageCost; return safe; });
  return { data, meta: { page: input.page, perPage: input.perPage, totalItems, totalPages: Math.ceil(totalItems / input.perPage) } };
}

export async function inventorySummary(input: { storeId?: string; storeIds?: string[]; includeCosts: boolean }) {
  const rows = await inventoryRows(input);
  const total = rows.reduce((sum, row) => ({ onHand: sum.onHand + row.totals.onHand, reserved: sum.reserved + row.totals.reserved, available: sum.available + row.totals.available, pendingInspection: sum.pendingInspection + row.totals.pendingInspection, damaged: sum.damaged + row.totals.damaged, inTransit: sum.inTransit + row.totals.inTransit }), { onHand: 0, reserved: 0, available: 0, pendingInspection: 0, damaged: 0, inTransit: 0 });
  const lowStockVariants = rows.filter((row) => row.stockStatus === "low").length, outOfStockVariants = rows.filter((row) => row.stockStatus === "out_of_stock").length;
  const summary: Record<string, unknown> = { onHandUnits: total.onHand, reservedUnits: total.reserved, availableUnits: total.available, lowStockVariants, outOfStockVariants, pendingInspectionUnits: total.pendingInspection, damagedUnits: total.damaged };
  if (input.includeCosts) {
    const onHandAndPendingInspection = rows.reduce((sum, row) => sum.plus(new Decimal(row.totals.onHand + row.totals.pendingInspection).mul(row.averageCost)), new Decimal(0));
    const inTransit = rows.reduce((sum, row) => sum.plus(new Decimal(row.totals.inTransit).mul(row.averageCost)), new Decimal(0));
    summary.valuation = { onHandAndPendingInspection: onHandAndPendingInspection.toFixed(2), inTransit: inTransit.toFixed(2), total: onHandAndPendingInspection.plus(inTransit).toFixed(2) };
  }
  return summary;
}
