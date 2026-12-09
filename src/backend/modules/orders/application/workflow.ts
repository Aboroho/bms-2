import "server-only";
import { db } from "@/backend/infrastructure-database";
import { AppError, conflict, forbidden, notFound, validationError } from "@/backend/shared/errors";
import type { Prisma } from "@/generated/prisma/client";
import { derivePostDispatchStatus, type LineStatus } from "@/backend/modules/orders/domain/status";

function storeAllowed(user: { permissions: string[]; assignedStores: { id: string }[] }, storeId: string) {
  if (!user.permissions.includes("*") && !user.assignedStores.some((s) => s.id === storeId)) throw forbidden();
}
async function recordStatusChange(tx: Prisma.TransactionClient, orderId: string, fromStatus: string | null, toStatus: string, actorId: string, reason?: string, details?: object) {
  await tx.orderStatusHistory.create({ data: { orderId, fromStatus: fromStatus as never, toStatus: toStatus as never, actorId, reason, details } });
}
export async function confirmOrder(user: { id: string; permissions: string[]; assignedStores: { id: string }[] }, orderId: string, version?: number) {
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { lines: { orderBy: { variantId: "asc" } } } });
    if (!order) throw notFound();
    storeAllowed(user, order.storeId);
    if (version !== undefined && order.version !== version) throw new AppError(409, "VERSION_CONFLICT", "This order changed. Reload before confirming.", { currentVersion: order.version });
    if (order.internalStatus !== "PENDING") throw conflict("Only Pending orders can be confirmed.");
    const shortages: Array<{ sku: string; required: number; available: number }> = [];
    for (const line of order.lines) {
      await tx.inventoryBalance.upsert({ where: { variantId_storeId: { variantId: line.variantId, storeId: order.storeId } }, create: { variantId: line.variantId, storeId: order.storeId }, update: {} });
      const affected = await tx.$executeRaw`UPDATE inventory_balances SET reserved = reserved + ${line.quantity}, version = version + 1 WHERE variant_id = ${line.variantId} AND store_id = ${order.storeId} AND on_hand - reserved >= ${line.quantity}`;
      if (affected !== 1) {
        const balance = await tx.inventoryBalance.findUnique({ where: { variantId_storeId: { variantId: line.variantId, storeId: order.storeId } } });
        const variant = await tx.productVariant.findUnique({ where: { id: line.variantId }, select: { sku: true } });
        shortages.push({ sku: variant?.sku ?? line.skuSnapshot, required: line.quantity, available: (balance?.onHand ?? 0) - (balance?.reserved ?? 0) });
      }
    }
    if (shortages.length) throw new AppError(409, "INSUFFICIENT_AVAILABLE_STOCK", "One or more lines have insufficient available stock.", { shortages });
    for (const line of order.lines) {
      await tx.orderStockReservation.create({ data: { orderId: order.id, orderLineId: line.id, quantity: line.quantity } });
      await tx.inventoryMovement.create({ data: { variantId: line.variantId, storeId: order.storeId, bucket: "RESERVED", quantity: line.quantity, type: "RESERVATION", referenceType: "order", referenceId: order.id, actorId: user.id } });
    }
    const updated = await tx.order.update({ where: { id: order.id }, data: { internalStatus: "CONFIRMED", version: { increment: 1 } } });
    await recordStatusChange(tx, order.id, order.internalStatus, "CONFIRMED", user.id);
    await tx.activityLog.create({ data: { actorId: user.id, action: "order.confirmed", module: "orders", resourceId: order.id, before: { status: order.internalStatus }, after: { status: "CONFIRMED" } } });
    return updated;
  }, { timeout: 20000 });
}
async function releaseReservations(tx: Prisma.TransactionClient, userId: string, order: { id: string; storeId: string }) {
  const reservations = await tx.orderStockReservation.findMany({ where: { orderId: order.id, active: true }, include: { orderLine: true }, orderBy: { orderLine: { variantId: "asc" } } });
  for (const reservation of reservations) {
    const line = reservation.orderLine;
    const affected = await tx.$executeRaw`UPDATE inventory_balances SET reserved = reserved - ${reservation.quantity}, version = version + 1 WHERE variant_id = ${line.variantId} AND store_id = ${order.storeId} AND reserved >= ${reservation.quantity}`;
    if (affected !== 1) throw conflict(`Reservation balance no longer matches ${line.skuSnapshot}.`);
    await tx.inventoryMovement.create({ data: { variantId: line.variantId, storeId: order.storeId, bucket: "RESERVED", quantity: -reservation.quantity, type: "RESERVATION_RELEASE", referenceType: "order", referenceId: order.id, actorId: userId } });
    await tx.orderStockReservation.update({ where: { id: reservation.id }, data: { active: false, releasedAt: new Date() } });
  }
}
export async function holdOrder(user: { id: string; permissions: string[]; assignedStores: { id: string }[] }, orderId: string, reason: string, version?: number) {
  if (reason.trim().length < 5) throw validationError("A reason of at least five characters is required.");
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw notFound();
    storeAllowed(user, order.storeId);
    if (version !== undefined && order.version !== version) throw new AppError(409, "VERSION_CONFLICT", "This order changed. Reload before placing it on hold.", { currentVersion: order.version });
    if (!["PENDING", "CONFIRMED"].includes(order.internalStatus)) throw conflict("Only Pending or Confirmed orders can be placed on hold.");
    if (order.internalStatus === "CONFIRMED") await releaseReservations(tx, user.id, order);
    const updated = await tx.order.update({ where: { id: orderId }, data: { internalStatus: "ON_HOLD", version: { increment: 1 } } });
    await recordStatusChange(tx, orderId, order.internalStatus, "ON_HOLD", user.id, reason);
    await tx.activityLog.create({ data: { actorId: user.id, action: "order.held", module: "orders", resourceId: orderId, reason, before: { status: order.internalStatus }, after: { status: "ON_HOLD" } } });
    return updated;
  });
}
export async function releaseOrderHold(user: { id: string; permissions: string[]; assignedStores: { id: string }[] }, orderId: string, version?: number) {
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw notFound();
    storeAllowed(user, order.storeId);
    if (version !== undefined && order.version !== version) throw new AppError(409, "VERSION_CONFLICT", "This order changed. Reload before releasing its hold.", { currentVersion: order.version });
    if (order.internalStatus !== "ON_HOLD") throw conflict("Only On Hold orders can return to Pending.");
    const updated = await tx.order.update({ where: { id: orderId }, data: { internalStatus: "PENDING", version: { increment: 1 } } });
    await recordStatusChange(tx, orderId, order.internalStatus, "PENDING", user.id);
    await tx.activityLog.create({ data: { actorId: user.id, action: "order.hold_released", module: "orders", resourceId: orderId, before: { status: order.internalStatus }, after: { status: "PENDING" } } });
    return updated;
  });
}
export async function cancelOrder(user: { id: string; permissions: string[]; assignedStores: { id: string }[] }, orderId: string, reason: string, version?: number) {
  if (reason.trim().length < 5) throw validationError("A reason of at least five characters is required.");
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw notFound();
    storeAllowed(user, order.storeId);
    if (version !== undefined && order.version !== version) throw new AppError(409, "VERSION_CONFLICT", "This order changed. Reload before cancelling.", { currentVersion: order.version });
    if (!["PENDING", "PRE_ORDER", "ON_HOLD", "CONFIRMED", "READY_TO_DISPATCH"].includes(order.internalStatus)) throw conflict("After dispatch, use the return workflow instead of cancelling.");
    if (["CONFIRMED", "READY_TO_DISPATCH"].includes(order.internalStatus)) await releaseReservations(tx, user.id, order);
    const warnings = Array.isArray(order.warnings) ? order.warnings : [];
    if (order.internalStatus === "READY_TO_DISPATCH") warnings.push({ code: "courier_cancel_required", message: "Courier cancellation must be confirmed manually." });
    const updated = await tx.order.update({ where: { id: orderId }, data: { internalStatus: "CANCELLED", warnings, version: { increment: 1 } } });
    await recordStatusChange(tx, orderId, order.internalStatus, "CANCELLED", user.id, reason, { warnings });
    await tx.activityLog.create({ data: { actorId: user.id, action: "order.cancelled", module: "orders", resourceId: orderId, reason, before: { status: order.internalStatus }, after: { status: "CANCELLED", warnings } } });
    return updated;
  });
}
export async function movePreOrderToPending(user: { id: string; permissions: string[]; assignedStores: { id: string }[] }, orderId: string, version?: number) {
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { lines: true } });
    if (!order) throw notFound();
    storeAllowed(user, order.storeId);
    if (version !== undefined && order.version !== version) throw new AppError(409, "VERSION_CONFLICT", "This order changed. Reload before moving it to Pending.", { currentVersion: order.version });
    if (order.internalStatus !== "PRE_ORDER") throw conflict("Only Pre-order orders can be moved to Pending.");
    const shortages = [];
    for (const line of order.lines) {
      const balance = await tx.inventoryBalance.findUnique({ where: { variantId_storeId: { variantId: line.variantId, storeId: order.storeId } } });
      const available = (balance?.onHand ?? 0) - (balance?.reserved ?? 0);
      if (available < line.quantity) shortages.push({ sku: line.skuSnapshot, required: line.quantity, available, shortBy: line.quantity - available });
    }
    if (shortages.length) throw new AppError(409, "INSUFFICIENT_AVAILABLE_STOCK", "Stock is not yet available for every order line.", { shortages });
    const updated = await tx.order.update({ where: { id: orderId }, data: { internalStatus: "PENDING", version: { increment: 1 } } });
    await recordStatusChange(tx, orderId, order.internalStatus, "PENDING", user.id);
    await tx.activityLog.create({ data: { actorId: user.id, action: "order.preorder_released", module: "orders", resourceId: orderId, before: { status: "PRE_ORDER" }, after: { status: "PENDING" } } });
    return updated;
  });
}
export async function markLineDelivered(user: { id: string; permissions: string[]; assignedStores: { id: string }[] }, orderId: string, lineId: string, deliveredAt: string, reason: string, version?: number) {
  if (reason.trim().length < 5) throw validationError("A reason of at least five characters is required.");
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { lines: true } });
    if (!order) throw notFound();
    storeAllowed(user, order.storeId);
    if (version !== undefined && order.version !== version) throw new AppError(409, "VERSION_CONFLICT", "This order changed. Reload before resolving delivery.", { currentVersion: order.version });
    if (!["DISPATCHED", "PARTIALLY_DELIVERED"].includes(order.internalStatus)) throw conflict("Only dispatched orders can resolve line delivery.");
    const line = order.lines.find((item) => item.id === lineId);
    if (!line) throw notFound();
    if (line.lineStatus !== "DISPATCHED") throw conflict("Only a dispatched line can be marked Delivered.");
    const instant = new Date(deliveredAt);
    if (!Number.isFinite(instant.getTime()) || instant.getTime() > Date.now()) throw validationError("Delivery time must be valid and cannot be in the future.");
    await tx.orderLine.update({ where: { id: lineId }, data: { lineStatus: "DELIVERED", deliveredAt: instant } });
    const updatedLines = order.lines.map((item) => item.id === lineId ? { ...item, lineStatus: "DELIVERED", deliveredAt: instant } : item);
    const status = derivePostDispatchStatus(updatedLines.map(item => ({ status: item.lineStatus.toLowerCase() as LineStatus }))).toUpperCase() as typeof order.internalStatus;
    const updated = await tx.order.update({ where: { id: orderId }, data: { internalStatus: status, version: { increment: 1 } } });
    if (status !== order.internalStatus) await recordStatusChange(tx, orderId, order.internalStatus, status, user.id, reason, { lineId, deliveredAt: instant.toISOString() });
    await tx.activityLog.create({ data: { actorId: user.id, action: "order.line_delivered", module: "orders", resourceId: lineId, reason, after: { orderId, status, deliveredAt: instant.toISOString() } } });
    return updated;
  });
}
export async function dispatchOrder(user: { id: string; permissions: string[]; assignedStores: { id: string }[] }, orderId: string, version?: number) {
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { lines: { orderBy: { variantId: "asc" } }, reservations: { where: { active: true } } } });
    if (!order) throw notFound();
    storeAllowed(user, order.storeId);
    if (version !== undefined && order.version !== version) throw new AppError(409, "VERSION_CONFLICT", "This order changed. Reload before dispatching.", { currentVersion: order.version });
    if (order.internalStatus !== "READY_TO_DISPATCH") throw conflict("Order must be Ready to Dispatch before it can be dispatched.");
    for (const line of order.lines) {
      const balance = await tx.$executeRaw`UPDATE inventory_balances SET on_hand = on_hand - ${line.quantity}, reserved = reserved - ${line.quantity}, version = version + 1 WHERE variant_id = ${line.variantId} AND store_id = ${order.storeId} AND on_hand >= ${line.quantity} AND reserved >= ${line.quantity}`;
      if (balance !== 1) throw conflict(`Reserved stock changed for ${line.skuSnapshot}; dispatch was not completed.`);
      const variant = await tx.productVariant.findUniqueOrThrow({ where: { id: line.variantId } });
      await tx.orderLine.update({ where: { id: line.id }, data: { lineStatus: "DISPATCHED", costSnapshot: variant.averageCost } });
      await tx.inventoryMovement.create({ data: { variantId: line.variantId, storeId: order.storeId, bucket: "ON_HAND", quantity: -line.quantity, type: "ORDER_DISPATCH", referenceType: "order", referenceId: order.id, actorId: user.id } });
      await tx.inventoryMovement.create({ data: { variantId: line.variantId, storeId: order.storeId, bucket: "RESERVED", quantity: -line.quantity, type: "RESERVATION_RELEASE", referenceType: "order", referenceId: order.id, actorId: user.id } });
    }
    if (order.reservations.length) await tx.orderStockReservation.updateMany({ where: { orderId: order.id, active: true }, data: { active: false, releasedAt: new Date() } });
    const updated = await tx.order.update({ where: { id: order.id }, data: { internalStatus: "DISPATCHED", version: { increment: 1 } } });
    await recordStatusChange(tx, order.id, order.internalStatus, "DISPATCHED", user.id);
    await tx.activityLog.create({ data: { actorId: user.id, action: "order.dispatched", module: "orders", resourceId: order.id, before: { status: order.internalStatus }, after: { status: "DISPATCHED" } } });
    return updated;
  }, { timeout: 20000 });
}
