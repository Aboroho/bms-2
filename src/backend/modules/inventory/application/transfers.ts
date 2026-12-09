import "server-only";
import { db } from "@/backend/infrastructure-database";
import { forbidden, notFound, validationError, AppError } from "@/backend/shared/errors";
import type { Prisma } from "@/generated/prisma/client";
import type { TransferCreate } from "@/shared/contracts/transfers";

type Actor = { id: string; permissions: string[]; assignedStores: { id: string }[] };
const isAdmin = (user: Actor) => user.permissions.includes("*");
function canAccess(user: Actor, storeId: string) { return isAdmin(user) || user.assignedStores.some((store) => store.id === storeId); }
function assertAccess(user: Actor, storeId: string) { if (!canAccess(user, storeId)) throw forbidden(); }
async function nextNumber(tx: Prisma.TransactionClient) {
  await tx.documentSequence.upsert({ where: { name: "transfers" }, create: { name: "transfers", value: 1n }, update: { value: { increment: 1n } } });
  const sequence = await tx.documentSequence.findUniqueOrThrow({ where: { name: "transfers" } });
  return `TRF-${String(sequence.value).padStart(6, "0")}`;
}
export async function listTransfers(user: Actor) {
  const storeIds = user.assignedStores.map((store) => store.id);
  return db.transfer.findMany({ where: isAdmin(user) ? {} : { OR: [{ sourceStoreId: { in: storeIds } }, { destinationStoreId: { in: storeIds } }] }, include: { sourceStore: { select: { id: true, name: true } }, destinationStore: { select: { id: true, name: true } }, lines: true }, orderBy: { createdAt: "desc" }, take: 200 });
}
export async function getTransferOptions(user: Actor, storeId: string) {
  assertAccess(user, storeId);
  return db.productVariant.findMany({ where: { active: true, product: { active: true } }, select: { id: true, sku: true, label: true, product: { select: { name: true } }, balances: { where: { storeId }, select: { onHand: true, reserved: true } } }, orderBy: [{ product: { name: "asc" } }, { sku: "asc" }] }).then((variants) => variants.map((variant) => ({ id: variant.id, sku: variant.sku, label: variant.label, product: variant.product, available: (variant.balances[0]?.onHand ?? 0) - (variant.balances[0]?.reserved ?? 0) })));
}
export async function createTransfer(user: Actor, input: TransferCreate) {
  assertAccess(user, input.sourceStoreId);
  assertAccess(user, input.destinationStoreId);
  if (input.sourceStoreId === input.destinationStoreId) throw validationError("Source and destination must be different stores.");
  return db.$transaction(async (tx) => {
    const [source, destination, variants] = await Promise.all([
      tx.store.findFirst({ where: { id: input.sourceStoreId, active: true } }),
      tx.store.findFirst({ where: { id: input.destinationStoreId, active: true } }),
      tx.productVariant.findMany({ where: { id: { in: input.lines.map((line) => line.variantId) }, active: true, product: { active: true } }, include: { product: true } }),
    ]);
    if (!source || !destination) throw notFound();
    if (variants.length !== input.lines.length) throw validationError("One or more transfer variants are inactive or unavailable.");
    const transferNumber = await nextNumber(tx);
    return tx.transfer.create({ data: { transferNumber, sourceStoreId: source.id, destinationStoreId: destination.id, reason: input.reason, createdById: user.id, lines: { create: input.lines.map((line) => { const variant = variants.find((item) => item.id === line.variantId)!; return { variantId: variant.id, skuSnapshot: variant.sku, productNameSnapshot: variant.product.name, variantLabelSnapshot: variant.label, quantity: line.quantity }; }) } }, include: { sourceStore: { select: { id: true, name: true } }, destinationStore: { select: { id: true, name: true } }, lines: true } });
  });
}
export async function getTransfer(user: Actor, id: string) {
  const transfer = await db.transfer.findUnique({ where: { id }, include: { sourceStore: { select: { id: true, name: true } }, destinationStore: { select: { id: true, name: true } }, lines: true } });
  if (!transfer || (!canAccess(user, transfer.sourceStoreId) && !canAccess(user, transfer.destinationStoreId))) throw notFound();
  return transfer;
}
export async function cancelTransfer(user: Actor, id: string, reason: string) {
  return db.$transaction(async (tx) => {
    const transfer = await tx.transfer.findUnique({ where: { id }, include: { lines: true } });
    if (!transfer) throw notFound();
    assertAccess(user, transfer.sourceStoreId);
    if (transfer.status !== "DRAFT") throw new AppError(409, "TRANSFER_NOT_DRAFT", "Only draft transfers can be cancelled.");
    const changed = await tx.transfer.updateMany({ where: { id, status: "DRAFT" }, data: { status: "CANCELLED", reason, cancelledById: user.id, cancelledAt: new Date() } });
    if (!changed.count) throw new AppError(409, "TRANSFER_CHANGED", "This transfer changed. Refresh and try again.");
    await tx.activityLog.create({ data: { actorId: user.id, action: "transfer.cancelled", module: "inventory", resourceId: id, reason, before: { status: transfer.status }, after: { status: "CANCELLED" } } });
    return tx.transfer.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  });
}
export async function confirmTransfer(user: Actor, id: string) {
  return db.$transaction(async (tx) => {
    const transfer = await tx.transfer.findUnique({ where: { id }, include: { lines: true } });
    if (!transfer) throw notFound();
    assertAccess(user, transfer.sourceStoreId);
    if (transfer.status !== "DRAFT") throw new AppError(409, "TRANSFER_NOT_DRAFT", "Only draft transfers can be sent.");
    for (const line of transfer.lines) {
      await tx.inventoryBalance.upsert({ where: { variantId_storeId: { variantId: line.variantId, storeId: transfer.sourceStoreId } }, create: { variantId: line.variantId, storeId: transfer.sourceStoreId }, update: {} });
      const updated = await tx.$executeRaw`UPDATE inventory_balances SET on_hand = on_hand - ${line.quantity}, version = version + 1 WHERE variant_id = ${line.variantId} AND store_id = ${transfer.sourceStoreId} AND on_hand - reserved >= ${line.quantity}`;
      if (updated !== 1) throw new AppError(409, "INSUFFICIENT_AVAILABLE_STOCK", `Insufficient available stock for ${line.skuSnapshot}.`);
      await tx.inventoryMovement.create({ data: { variantId: line.variantId, storeId: transfer.sourceStoreId, bucket: "ON_HAND", quantity: -line.quantity, type: "TRANSFER_OUT", referenceType: "transfer", referenceId: id, actorId: user.id } });
    }
    const changed = await tx.transfer.updateMany({ where: { id, status: "DRAFT" }, data: { status: "IN_TRANSIT", sentById: user.id, sentAt: new Date() } });
    if (!changed.count) throw new AppError(409, "TRANSFER_CHANGED", "This transfer changed. Refresh and try again.");
    await tx.activityLog.create({ data: { actorId: user.id, action: "transfer.sent", module: "inventory", resourceId: id, after: { status: "IN_TRANSIT" } } });
    return tx.transfer.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  }, { maxWait: 10000, timeout: 20000 });
}
export async function receiveTransfer(user: Actor, id: string) {
  return db.$transaction(async (tx) => {
    const transfer = await tx.transfer.findUnique({ where: { id }, include: { lines: true } });
    if (!transfer) throw notFound();
    assertAccess(user, transfer.destinationStoreId);
    if (transfer.status !== "IN_TRANSIT") throw new AppError(409, "TRANSFER_NOT_IN_TRANSIT", "Only in-transit transfers can be received.");
    for (const line of transfer.lines) {
      await tx.inventoryBalance.upsert({ where: { variantId_storeId: { variantId: line.variantId, storeId: transfer.destinationStoreId } }, create: { variantId: line.variantId, storeId: transfer.destinationStoreId, onHand: line.quantity }, update: { onHand: { increment: line.quantity }, version: { increment: 1 } } });
      await tx.inventoryMovement.create({ data: { variantId: line.variantId, storeId: transfer.destinationStoreId, bucket: "ON_HAND", quantity: line.quantity, type: "TRANSFER_IN", referenceType: "transfer", referenceId: id, actorId: user.id } });
    }
    const changed = await tx.transfer.updateMany({ where: { id, status: "IN_TRANSIT" }, data: { status: "RECEIVED", receivedById: user.id, receivedAt: new Date() } });
    if (!changed.count) throw new AppError(409, "TRANSFER_CHANGED", "This transfer changed. Refresh and try again.");
    await tx.activityLog.create({ data: { actorId: user.id, action: "transfer.received", module: "inventory", resourceId: id, after: { status: "RECEIVED" } } });
    return tx.transfer.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  }, { maxWait: 10000, timeout: 20000 });
}
