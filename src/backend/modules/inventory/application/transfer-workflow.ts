import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { AppError } from '@/backend/shared/http/errors';
import { transferShortages } from '@/backend/modules/inventory/domain/transfers';

type Actor = { id: number; isAdministrator: boolean; assignedStores: { id: string }[] };

type WorkflowInput = { tx: Prisma.TransactionClient; transferPublicId: string; version: number; actor: Actor; requestId: string; reason?: string; receivedAt?: Date; note?: string | null };

async function lockTransfer(tx: Prisma.TransactionClient, transferPublicId: string, expectedVersion: number) {
  const transfer = await tx.transfer.findUnique({ where: { publicId: transferPublicId }, include: { lines: { include: { variant: true } }, sourceStore: true, destinationStore: true } });
  if (!transfer) throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
  const locked = await tx.$queryRaw<Array<{ version: number; status: string }>>`SELECT version, status FROM transfers WHERE id = ${transfer.id} FOR UPDATE`;
  if (!locked[0]) throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
  if (locked[0].version !== expectedVersion) throw new AppError(409, 'VERSION_CONFLICT', 'This transfer changed. Reload it before continuing.', undefined, { currentVersion: locked[0].version });
  return { transfer, status: locked[0].status };
}

function canAccess(actor: Actor, storePublicId: string) {
  return actor.isAdministrator || actor.assignedStores.some((store) => store.id === storePublicId);
}

export async function confirmTransfer(input: WorkflowInput) {
  const { tx, actor, requestId } = input;
  const { transfer, status } = await lockTransfer(tx, input.transferPublicId, input.version);
  if (status !== 'DRAFT') throw new AppError(409, 'TRANSFER_NOT_DRAFT', 'Only a Draft transfer can be confirmed.');
  if (!canAccess(actor, transfer.sourceStore.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You are not assigned to the source store.');
  const stockByVariant = new Map<string, { onHand: number; reserved: number }>();
  for (const line of [...transfer.lines].sort((a, b) => a.variantId - b.variantId)) {
    await tx.inventoryBalance.upsert({ where: { storeId_variantId: { storeId: transfer.sourceStoreId, variantId: line.variantId } }, update: {}, create: { storeId: transfer.sourceStoreId, variantId: line.variantId } });
    const rows = await tx.$queryRaw<Array<{ on_hand: number; reserved: number }>>`SELECT on_hand, reserved FROM inventory_balances WHERE store_id = ${transfer.sourceStoreId} AND variant_id = ${line.variantId} FOR UPDATE`;
    const balance = rows[0] ?? { on_hand: 0, reserved: 0 };
    stockByVariant.set(line.variant.publicId, { onHand: balance.on_hand, reserved: balance.reserved });
  }
  const shortages = transferShortages(transfer.lines.map((line) => ({ variantId: line.variant.publicId, sku: line.skuSnapshot, quantity: line.quantity })), stockByVariant);
  if (shortages.length) throw new AppError(409, 'INSUFFICIENT_AVAILABLE_STOCK', 'One or more transfer lines exceed available stock.', undefined, { shortages });
  for (const line of [...transfer.lines].sort((a, b) => a.variantId - b.variantId)) {
    await tx.inventoryBalance.update({ where: { storeId_variantId: { storeId: transfer.sourceStoreId, variantId: line.variantId } }, data: { onHand: { decrement: line.quantity }, version: { increment: 1 } } });
    await tx.inventoryMovement.createMany({ data: [
      { storeId: transfer.sourceStoreId, variantId: line.variantId, bucket: 'ON_HAND', quantity: -line.quantity, type: 'TRANSFER_OUT', referenceType: 'transfer', referenceId: transfer.publicId, actorId: actor.id },
      { storeId: transfer.sourceStoreId, variantId: line.variantId, bucket: 'IN_TRANSIT', quantity: line.quantity, type: 'TRANSFER_OUT', referenceType: 'transfer', referenceId: transfer.publicId, actorId: actor.id },
    ] });
  }
  const updated = await tx.transfer.update({ where: { id: transfer.id }, data: { status: 'IN_TRANSIT', sentAt: new Date(), version: { increment: 1 } } });
  await tx.activityLog.create({ data: { actorId: actor.id, action: 'transfer.confirmed', module: 'inventory', referenceType: 'transfer', referenceId: transfer.publicId, requestId, beforeJson: { status: 'DRAFT', version: input.version }, afterJson: { status: 'IN_TRANSIT', version: updated.version } } });
  return { id: transfer.publicId, number: transfer.number, status: 'in_transit', version: updated.version };
}

export async function receiveTransfer(input: WorkflowInput) {
  const { tx, actor, requestId } = input;
  const { transfer, status } = await lockTransfer(tx, input.transferPublicId, input.version);
  if (status !== 'IN_TRANSIT') throw new AppError(409, 'TRANSFER_NOT_IN_TRANSIT', 'Only an In Transit transfer can be received.');
  if (!canAccess(actor, transfer.destinationStore.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You are not assigned to the destination store.');
  for (const line of [...transfer.lines].sort((a, b) => a.variantId - b.variantId)) {
    await tx.inventoryBalance.upsert({ where: { storeId_variantId: { storeId: transfer.destinationStoreId, variantId: line.variantId } }, update: {}, create: { storeId: transfer.destinationStoreId, variantId: line.variantId } });
    await tx.$queryRaw`SELECT id FROM inventory_balances WHERE store_id = ${transfer.destinationStoreId} AND variant_id = ${line.variantId} FOR UPDATE`;
  }
  for (const line of [...transfer.lines].sort((a, b) => a.variantId - b.variantId)) {
    await tx.inventoryBalance.update({ where: { storeId_variantId: { storeId: transfer.destinationStoreId, variantId: line.variantId } }, data: { onHand: { increment: line.quantity }, version: { increment: 1 } } });
    await tx.inventoryMovement.createMany({ data: [
      { storeId: transfer.sourceStoreId, variantId: line.variantId, bucket: 'IN_TRANSIT', quantity: -line.quantity, type: 'TRANSFER_IN', referenceType: 'transfer', referenceId: transfer.publicId, actorId: actor.id },
      { storeId: transfer.destinationStoreId, variantId: line.variantId, bucket: 'ON_HAND', quantity: line.quantity, type: 'TRANSFER_IN', referenceType: 'transfer', referenceId: transfer.publicId, actorId: actor.id },
    ] });
  }
  const updated = await tx.transfer.update({ where: { id: transfer.id }, data: { status: 'RECEIVED', receivedAt: input.receivedAt ?? new Date(), version: { increment: 1 } } });
  await tx.activityLog.create({ data: { actorId: actor.id, action: 'transfer.received', module: 'inventory', referenceType: 'transfer', referenceId: transfer.publicId, requestId, afterJson: { status: 'RECEIVED', version: updated.version, lineCount: transfer.lines.length, note: input.note ?? null } } });
  return { id: transfer.publicId, number: transfer.number, status: 'received', version: updated.version, receivedLines: transfer.lines.length };
}

export async function cancelTransfer(input: WorkflowInput) {
  const { tx, actor, requestId } = input;
  if (!input.reason || input.reason.trim().length < 5) throw new AppError(422, 'REASON_REQUIRED', 'A cancellation reason of at least five characters is required.');
  const { transfer, status } = await lockTransfer(tx, input.transferPublicId, input.version);
  if (status !== 'DRAFT') throw new AppError(409, 'TRANSFER_NOT_CANCELLABLE', 'Only a Draft transfer can be cancelled. In Transit stock must be received or corrected through an audited workflow.');
  if (!canAccess(actor, transfer.sourceStore.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You are not assigned to the source store.');
  const updated = await tx.transfer.update({ where: { id: transfer.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), version: { increment: 1 } } });
  await tx.activityLog.create({ data: { actorId: actor.id, action: 'transfer.cancelled', module: 'inventory', referenceType: 'transfer', referenceId: transfer.publicId, reason: input.reason, requestId, beforeJson: { status: 'DRAFT' }, afterJson: { status: 'CANCELLED', version: updated.version } } });
  return { id: transfer.publicId, number: transfer.number, status: 'cancelled', version: updated.version };
}
