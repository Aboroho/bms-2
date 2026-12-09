import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string }> };
const schema = z.object({ version: z.number().int().positive(), reason: z.string().trim().min(5).max(500), confirmation: z.literal(true) }).strict();

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const user = await requireUser('orders.courier'); const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json()); if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a reason, current order version and confirmation.');
    const { orderId } = await params; const input = parsed.data; const scope = `order.ready_to_dispatch:${user.id}:${orderId}`; const digest = hashRequest(input);
    const result = await db.$transaction(async (tx) => {
      const existing = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (existing && existing.expiresAt > new Date()) { if (existing.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: existing.responseJson as object }; }
      if (existing) await tx.idempotencyRecord.delete({ where: { id: existing.id } });
      const found = await tx.order.findUnique({ where: { publicId: orderId } }); if (!found) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      const locked = await tx.$queryRaw<Array<{ status: string; version: number; inventory_state: string }>>`SELECT internal_status AS status, version, inventory_state FROM orders WHERE id = ${found.id} FOR UPDATE`;
      const order = locked[0]; if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      if (order.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before continuing.', undefined, { currentVersion: order.version });
      if (order.status !== 'CONFIRMED' || order.inventory_state !== 'RESERVED') throw new AppError(409, 'INVALID_STATUS_TRANSITION', 'Only Confirmed orders with reserved stock can be marked Ready to Dispatch.');
      if (!user.isAdministrator) { const store = await tx.store.findUnique({ where: { id: found.storeId }, select: { publicId: true } }); if (!store || !user.assignedStores.some((item) => item.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot update orders for this store.'); }
      const lines = await tx.$queryRaw<Array<{ id: number; quantity: number }>>`SELECT id, quantity FROM order_lines WHERE order_id = ${found.id} ORDER BY id ASC FOR UPDATE`;
      if (!lines.length) throw new AppError(409, 'EMPTY_ORDER', 'An empty order cannot be readied for dispatch.');
      await tx.$queryRaw`SELECT id FROM order_stock_reservations WHERE order_id = ${found.id} AND status IN ('ACTIVE','PARTIALLY_RELEASED') ORDER BY variant_id, id FOR UPDATE`;
      const reservations = await tx.orderStockReservation.findMany({ where: { orderId: found.id, status: { in: ['ACTIVE', 'PARTIALLY_RELEASED'] } }, orderBy: [{ orderLineId: 'asc' }, { id: 'asc' }] });
      for (const line of lines) {
        const reserved = reservations.filter((reservation) => reservation.orderLineId === line.id).reduce((sum, reservation) => sum + reservation.quantity - reservation.releasedQuantity, 0);
        if (reserved !== line.quantity) throw new AppError(409, 'RESERVATION_MISMATCH', 'Order reservations no longer match its lines. Reconfirm stock before dispatch.');
      }
      const updated = await tx.order.updateMany({ where: { id: found.id, version: input.version, status: 'CONFIRMED' }, data: { status: 'READY_TO_DISPATCH', version: { increment: 1 } } });
      if (updated.count !== 1) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before continuing.');
      await tx.orderStatusHistory.create({ data: { orderId: found.id, fromStatus: 'CONFIRMED', toStatus: 'READY_TO_DISPATCH', changeSource: 'USER', reason: input.reason, actorUserId: user.id } });
      const recordId = BigInt(found.id);
      const warning = await tx.recordWarning.findFirst({ where: { recordType: 'order', recordId, warningCode: 'courier_sync_required', isActive: true } });
      if (!warning) await tx.recordWarning.create({ data: { recordType: 'order', recordId, warningCode: 'courier_sync_required', severity: 'WARNING', message: 'No courier integration is configured. Staff marked this order Ready to Dispatch after manual courier booking; verify tracking and booking details separately.', createdBy: user.id } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'order.ready_to_dispatch', module: 'orders', referenceType: 'order', referenceId: found.publicId, reason: input.reason, requestId, beforeJson: { status: order.status, version: order.version, inventoryState: order.inventory_state }, afterJson: { status: 'READY_TO_DISPATCH', version: order.version + 1, inventoryState: order.inventory_state, courierSync: 'not_configured' } } });
      const response = { id: found.publicId, internalStatus: 'ready_to_dispatch', inventoryState: 'reserved', version: order.version + 1, courierSync: 'not_configured' };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'ORDER_READY_CONFLICT', 'This order conflicts with another operation.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
