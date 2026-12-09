import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string }> };
const schema = z.object({ version: z.number().int().positive(), confirmation: z.literal(true) }).strict();

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const user = await requireUser('orders.dispatch'); const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json()); if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide the current version and explicit dispatch confirmation.');
    const { orderId } = await params; const input = parsed.data; const scope = `order.dispatch:${user.id}:${orderId}`; const digest = hashRequest(input);
    const result = await db.$transaction(async (tx) => {
      const existing = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (existing && existing.expiresAt > new Date()) { if (existing.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: existing.responseJson as object }; }
      if (existing) await tx.idempotencyRecord.delete({ where: { id: existing.id } });
      const found = await tx.order.findUnique({ where: { publicId: orderId } }); if (!found) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      const locked = await tx.$queryRaw<Array<{ status: string; version: number; inventory_state: string }>>`SELECT internal_status AS status, version, inventory_state FROM orders WHERE id = ${found.id} FOR UPDATE`;
      const order = locked[0]; if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      if (order.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before dispatching.', undefined, { currentVersion: order.version });
      if (order.status !== 'READY_TO_DISPATCH' || order.inventory_state !== 'RESERVED') throw new AppError(409, 'INVALID_STATUS_TRANSITION', 'Only Ready to Dispatch orders with reserved stock can be dispatched.');
      if (!user.isAdministrator) { const store = await tx.store.findUnique({ where: { id: found.storeId }, select: { publicId: true } }); if (!store || !user.assignedStores.some((item) => item.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot dispatch orders for this store.'); }
      const lineIds = await tx.$queryRaw<Array<{ id: number; variant_id: number }>>`SELECT id, variant_id FROM order_lines WHERE order_id = ${found.id} ORDER BY variant_id, id FOR UPDATE`;
      if (!lineIds.length) throw new AppError(409, 'EMPTY_ORDER', 'An empty order cannot be dispatched.');
      await tx.$queryRaw`SELECT id FROM order_stock_reservations WHERE order_id = ${found.id} AND status IN ('ACTIVE','PARTIALLY_RELEASED') ORDER BY store_id, variant_id, id FOR UPDATE`;
      const [lines, reservations] = await Promise.all([
        tx.orderLine.findMany({ where: { orderId: found.id }, include: { variant: { select: { averageCost: true } } }, orderBy: [{ variantId: 'asc' }, { id: 'asc' }] }),
        tx.orderStockReservation.findMany({ where: { orderId: found.id, status: { in: ['ACTIVE', 'PARTIALLY_RELEASED'] } }, orderBy: [{ storeId: 'asc' }, { variantId: 'asc' }, { id: 'asc' }] }),
      ]);
      for (const line of lines) {
        const lineReservations = reservations.filter((reservation) => reservation.orderLineId === line.id);
        const remainingReserved = lineReservations.reduce((sum, reservation) => sum + reservation.quantity - reservation.releasedQuantity, 0);
        if (remainingReserved !== line.quantity || !lineReservations.length || lineReservations.some((reservation) => reservation.storeId !== found.storeId)) throw new AppError(409, 'RESERVATION_MISMATCH', `Reservation details no longer match order line ${line.variantSkuSnapshot}.`);
        const balanceRows = await tx.$queryRaw<Array<{ on_hand: number; reserved: number }>>`SELECT on_hand, reserved FROM inventory_balances WHERE store_id = ${found.storeId} AND variant_id = ${line.variantId} FOR UPDATE`;
        const balance = balanceRows[0]; if (!balance || balance.reserved < line.quantity) throw new AppError(409, 'RESERVATION_MISMATCH', `Reserved stock is insufficient for ${line.variantSkuSnapshot}.`);
        if (balance.on_hand < line.quantity) throw new AppError(409, 'INSUFFICIENT_ON_HAND', `On-hand stock is insufficient to dispatch ${line.variantSkuSnapshot}.`);
        await tx.inventoryBalance.update({ where: { storeId_variantId: { storeId: found.storeId, variantId: line.variantId } }, data: { onHand: { decrement: line.quantity }, reserved: { decrement: line.quantity }, version: { increment: 1 } } });
        await tx.orderLine.update({ where: { id: line.id }, data: { lineStatus: 'DISPATCHED', costSnapshot: line.variant.averageCost, costSnapshotQuantity: line.quantity } });
        await tx.inventoryMovement.createMany({ data: [
          { storeId: found.storeId, variantId: line.variantId, bucket: 'ON_HAND', quantity: -line.quantity, type: 'ORDER_DISPATCH', referenceType: 'order', referenceId: found.publicId, actorId: user.id },
          { storeId: found.storeId, variantId: line.variantId, bucket: 'RESERVED', quantity: -line.quantity, type: 'RESERVATION_RELEASE', referenceType: 'order', referenceId: found.publicId, actorId: user.id, reason: 'Reservation consumed by dispatch.' },
        ] });
        for (const reservation of lineReservations) {
          const remaining = reservation.quantity - reservation.releasedQuantity;
          await tx.orderStockReservation.update({ where: { id: reservation.id }, data: { releasedQuantity: reservation.quantity, status: 'CONSUMED', releasedAt: new Date() } });
          if (remaining < 0) throw new AppError(409, 'RESERVATION_MISMATCH', 'A reservation has an invalid released quantity.');
        }
      }
      const updated = await tx.order.updateMany({ where: { id: found.id, version: input.version, status: 'READY_TO_DISPATCH', inventoryState: 'RESERVED' }, data: { status: 'DISPATCHED', inventoryState: 'DEDUCTED', version: { increment: 1 } } });
      if (updated.count !== 1) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before dispatching.');
      await tx.orderStatusHistory.create({ data: { orderId: found.id, fromStatus: 'READY_TO_DISPATCH', toStatus: 'DISPATCHED', changeSource: 'USER', reason: 'Physically handed to courier; stock deducted at dispatch.', actorUserId: user.id } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'order.dispatched', module: 'orders', referenceType: 'order', referenceId: found.publicId, requestId, beforeJson: { status: order.status, version: order.version, inventoryState: order.inventory_state }, afterJson: { status: 'DISPATCHED', version: order.version + 1, inventoryState: 'DEDUCTED', lineCount: lines.length } } });
      const response = { id: found.publicId, internalStatus: 'dispatched', inventoryState: 'deducted', version: order.version + 1, lineCount: lines.length };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'ORDER_DISPATCH_CONFLICT', 'This order conflicts with another operation.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
