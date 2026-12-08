import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { hashRequest } from '@/backend/shared/security/crypto';
import { deriveOrderStatus } from '@/backend/modules/orders/domain/lifecycle';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string; action: string }> };
const schema = z.object({ version: z.number().int().positive(), reason: z.string().trim().min(5).max(500).optional(), confirmation: z.boolean().optional() }).strict();
const permissionByAction: Record<string, string> = { hold: 'orders.hold', 'release-hold': 'orders.edit', cancel: 'orders.cancel', 'move-to-pending': 'orders.edit' };

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const { orderId, action } = await params;
    const permission = permissionByAction[action];
    if (!permission) throw new AppError(404, 'NOT_FOUND', 'Order action not found.');
    const user = await requireUser(permission);
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the action details.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data;
    if (action === 'cancel' && !input.confirmation) throw new AppError(422, 'CONFIRMATION_REQUIRED', 'Confirm that this order should be cancelled.');
    if ((action === 'cancel' || action === 'hold') && !input.reason) throw new AppError(422, 'REASON_REQUIRED', 'A reason is required for this action.');
    const digest = hashRequest(input); const scope = `order.action:${action}:${user.id}:${orderId}`;
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) {
        if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.');
        return { data: previous.responseJson as object, replay: true };
      }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const found = await tx.order.findUnique({ where: { publicId: orderId } });
      if (!found) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      if (!user.isAdministrator) {
        const store = await tx.store.findUnique({ where: { id: found.storeId }, select: { publicId: true } });
        if (!store || !user.assignedStores.some((assigned) => assigned.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot change orders for this store.');
      }
      const locked = await tx.$queryRaw<Array<{ status: string; version: number; inventory_state: string }>>`SELECT internal_status AS status, version, inventory_state FROM orders WHERE id = ${found.id} FOR UPDATE`;
      const current = locked[0];
      if (!current) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      if (current.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before continuing.', undefined, { currentVersion: current.version });
      const transitions: Record<string, { from: string[]; to: 'ON_HOLD' | 'PENDING' | 'CANCELLED' }> = {
        hold: { from: ['PENDING', 'CONFIRMED'], to: 'ON_HOLD' },
        'release-hold': { from: ['ON_HOLD'], to: 'PENDING' },
        cancel: { from: ['PENDING', 'PRE_ORDER', 'ON_HOLD', 'CONFIRMED', 'READY_TO_DISPATCH'], to: 'CANCELLED' },
        'move-to-pending': { from: ['PRE_ORDER'], to: 'PENDING' },
      };
      const transition = transitions[action]!;
      if (!transition.from.includes(current.status)) throw new AppError(409, 'INVALID_STATUS_TRANSITION', `Cannot ${action} an order in ${current.status.toLowerCase().replaceAll('_', ' ')} status.`);
      if (action === 'move-to-pending') {
        const lines = await tx.$queryRaw<Array<{ variant_id: number; sku: string; quantity: number }>>`SELECT ol.variant_id, pv.sku, ol.quantity FROM order_lines ol JOIN product_variants pv ON pv.id = ol.variant_id WHERE ol.order_id = ${found.id} ORDER BY ol.variant_id`;
        const shortages: Array<{ sku: string; required: number; available: number; shortBy: number }> = [];
        for (const line of lines) {
          const balances = await tx.$queryRaw<Array<{ on_hand: number; reserved: number }>>`SELECT on_hand, reserved FROM inventory_balances WHERE store_id = ${found.storeId} AND variant_id = ${line.variant_id} FOR UPDATE`;
          const available = Math.max(0, (balances[0]?.on_hand ?? 0) - (balances[0]?.reserved ?? 0));
          if (line.quantity > available) shortages.push({ sku: line.sku, required: line.quantity, available, shortBy: line.quantity - available });
        }
        if (shortages.length) throw new AppError(409, 'INSUFFICIENT_AVAILABLE_STOCK', 'This Pre-order still has unavailable items.', undefined, { shortages });
      }
      const mustRelease = current.inventory_state === 'RESERVED' && ['hold', 'cancel'].includes(action);
      if (mustRelease) {
        const reservations = await tx.orderStockReservation.findMany({ where: { orderId: found.id, status: { in: ['ACTIVE', 'PARTIALLY_RELEASED'] } }, orderBy: [{ variantId: 'asc' }, { id: 'asc' }] });
        for (const reservation of reservations) {
          const remaining = reservation.quantity - reservation.releasedQuantity;
          if (remaining <= 0) continue;
          await tx.$queryRaw`SELECT id FROM inventory_balances WHERE store_id = ${reservation.storeId} AND variant_id = ${reservation.variantId} FOR UPDATE`;
          await tx.inventoryBalance.update({ where: { storeId_variantId: { storeId: reservation.storeId, variantId: reservation.variantId } }, data: { reserved: { decrement: remaining }, version: { increment: 1 } } });
          await tx.orderStockReservation.update({ where: { id: reservation.id }, data: { releasedQuantity: reservation.quantity, status: 'RELEASED', releasedAt: new Date() } });
          await tx.inventoryMovement.create({ data: { storeId: reservation.storeId, variantId: reservation.variantId, bucket: 'RESERVED', quantity: -remaining, type: 'RESERVATION_RELEASE', referenceType: 'order', referenceId: orderId, actorId: user.id, reason: input.reason ?? action } });
        }
      }
      const nextInventoryState = mustRelease ? 'NONE' : current.inventory_state === 'RESERVED' ? 'RESERVED' : 'NONE';
      const update = await tx.order.updateMany({ where: { id: found.id, version: input.version }, data: { status: transition.to, inventoryState: nextInventoryState, version: { increment: 1 } } });
      if (!update.count) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before continuing.');
      if (action === 'cancel' && found.isExchangeOrder) {
        const links = await tx.exchangeOrderLink.findMany({ where: { exchangeOrderId: found.id, status: 'PROCESSING' }, orderBy: { originalOrderId: 'asc' } });
        const receiptCount = await tx.exchangeGoodsReceipt.count({ where: { exchangeOrderLinkId: { in: links.map((link) => link.id) }, status: { not: 'REVERSED' } } });
        if (receiptCount > 0) throw new AppError(409, 'EXCHANGE_GOODS_RECEIPT_REQUIRES_RESOLUTION', 'This exchange cannot be cancelled until its received original goods are resolved by an administrator.');
        const originals = [...new Set(links.map((link) => link.originalOrderId))].sort((a, b) => a - b);
        for (const originalId of originals) await tx.$queryRaw`SELECT id FROM orders WHERE id = ${originalId} FOR UPDATE`;
        for (const link of links) {
          await tx.orderLine.updateMany({ where: { id: link.originalOrderLineId, lineStatus: 'EXCHANGE_PROCESSING' }, data: { lineStatus: 'DELIVERED' } });
          await tx.exchangeOrderLink.update({ where: { id: link.id }, data: { status: 'REVERTED', revertedAt: new Date(), revertReason: input.reason ?? 'Exchange order cancelled before delivery.' } });
          await tx.orderStatusHistory.create({ data: { orderId: link.originalOrderId, orderLineId: link.originalOrderLineId, fromStatus: 'EXCHANGE_PROCESSING', toStatus: 'DELIVERED', changeSource: 'USER', reason: `Exchange order ${found.number} cancelled`, actorUserId: user.id } });
        }
        for (const originalId of originals) {
          const originalLines = await tx.orderLine.findMany({ where: { orderId: originalId }, select: { lineStatus: true, inspectionStatus: true } });
          const originalStatus = deriveOrderStatus(originalLines.map((line) => ({ status: line.lineStatus, inspectionStatus: line.inspectionStatus })));
          await tx.order.update({ where: { id: originalId }, data: { status: originalStatus, version: { increment: 1 } } });
        }
      }
      await tx.orderStatusHistory.create({ data: { orderId: found.id, fromStatus: current.status, toStatus: transition.to, changeSource: 'USER', reason: input.reason ?? null, actorUserId: user.id } });
      if (action === 'cancel' && current.status === 'READY_TO_DISPATCH') {
        const recordId = BigInt(found.id);
        const warning = await tx.recordWarning.findFirst({ where: { recordType: 'order', recordId, warningCode: 'courier_sync_required', isActive: true } });
        if (!warning) await tx.recordWarning.create({ data: { recordType: 'order', recordId, warningCode: 'courier_sync_required', severity: 'WARNING', message: 'The order was cancelled internally before dispatch; verify courier cancellation manually.', createdBy: user.id } });
      }
      await tx.activityLog.create({ data: { actorId: user.id, action: `order.${action.replaceAll('-', '_')}`, module: 'orders', referenceType: 'order', referenceId: orderId, reason: input.reason ?? null, requestId, beforeJson: { status: current.status, inventoryState: current.inventory_state, version: current.version }, afterJson: { status: transition.to, inventoryState: mustRelease ? 'NONE' : current.inventory_state } } });
      const response = { id: orderId, internalStatus: transition.to.toLowerCase(), inventoryState: mustRelease ? 'none' : current.inventory_state.toLowerCase(), version: input.version + 1 };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'ORDER_ACTION_CONFLICT', 'This order action conflicts with another operation.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
