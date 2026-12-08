import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string }> };
const schema = z.object({ version: z.number().int().positive(), overrideStock: z.boolean().default(false), overrideReason: z.string().trim().min(5).max(500).nullable().optional() }).strict();

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('orders.confirm');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the confirmation details.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data;
    if (input.overrideStock && !user.permissions.includes('orders.stock_override')) throw new AppError(403, 'FORBIDDEN', 'You cannot authorize a stock override.');
    if (input.overrideStock && !input.overrideReason) throw new AppError(422, 'OVERRIDE_REASON_REQUIRED', 'A reason is required for stock override.');
    const { orderId } = await params; const digest = hashRequest(input); const scope = `order.confirm:${user.id}:${orderId}`;
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) {
        if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.');
        return { data: previous.responseJson as object, replay: true };
      }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const found = await tx.order.findUnique({ where: { publicId: orderId } });
      if (!found) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      const locked = await tx.$queryRaw<Array<{ id: number; status: string; version: number; store_id: number; inventory_state: string }>>`SELECT id, internal_status AS status, version, store_id, inventory_state FROM orders WHERE id = ${found.id} FOR UPDATE`;
      const order = locked[0];
      if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      if (!user.isAdministrator) {
        const visible = await tx.store.findUnique({ where: { id: found.storeId }, select: { publicId: true } });
        if (!visible || !user.assignedStores.some((store) => store.id === visible.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot confirm orders for this store.');
      }
      if (order.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before confirming.', undefined, { currentVersion: order.version });
      if (order.status === 'PRE_ORDER') throw new AppError(409, 'PREORDER_NOT_CONFIRMABLE', 'A Pre-order must be moved to Pending after stock is available.');
      if (order.status !== 'PENDING') throw new AppError(409, 'INVALID_STATUS_TRANSITION', 'Only Pending orders can be confirmed.');
      const lines = await tx.$queryRaw<Array<{ id: number; variant_id: number; quantity: number; sku: string }>>`SELECT ol.id, ol.variant_id, ol.quantity, pv.sku FROM order_lines ol JOIN product_variants pv ON pv.id = ol.variant_id WHERE ol.order_id = ${order.id} ORDER BY ol.variant_id FOR UPDATE`;
      if (!lines.length) throw new AppError(409, 'EMPTY_ORDER', 'An order with no lines cannot be confirmed.');
      const shortages: Array<{ sku: string; required: number; available: number; shortBy: number }> = [];
      for (const line of lines) {
        await tx.inventoryBalance.upsert({ where: { storeId_variantId: { storeId: order.store_id, variantId: line.variant_id } }, update: {}, create: { storeId: order.store_id, variantId: line.variant_id } });
        const rows = await tx.$queryRaw<Array<{ on_hand: number; reserved: number }>>`SELECT on_hand, reserved FROM inventory_balances WHERE store_id = ${order.store_id} AND variant_id = ${line.variant_id} FOR UPDATE`;
        const balance = rows[0];
        if (!balance) throw new AppError(500, 'INVENTORY_BALANCE_MISSING', 'Could not lock an inventory balance.');
        const available = Math.max(balance.on_hand - balance.reserved, 0);
        if (line.quantity > available) shortages.push({ sku: line.sku, required: line.quantity, available, shortBy: line.quantity - available });
      }
      if (shortages.length && !input.overrideStock) throw new AppError(409, 'INSUFFICIENT_AVAILABLE_STOCK', 'Not enough available stock to confirm this order.', undefined, { shortages });
      const now = new Date();
      for (const line of lines) {
        await tx.orderStockReservation.create({ data: { orderId: order.id, orderLineId: line.id, storeId: order.store_id, variantId: line.variant_id, quantity: line.quantity, status: 'ACTIVE', reservedAt: now, createdBy: user.id } });
        await tx.inventoryBalance.update({ where: { storeId_variantId: { storeId: order.store_id, variantId: line.variant_id } }, data: { reserved: { increment: line.quantity }, version: { increment: 1 } } });
        await tx.inventoryMovement.create({ data: { storeId: order.store_id, variantId: line.variant_id, bucket: 'RESERVED', quantity: line.quantity, type: 'RESERVATION', referenceType: 'order', referenceId: orderId, actorId: user.id, reason: input.overrideStock ? input.overrideReason : null } });
      }
      const updated = await tx.order.updateMany({ where: { id: order.id, version: input.version, status: 'PENDING' }, data: { status: 'CONFIRMED', inventoryState: 'RESERVED', version: { increment: 1 } } });
      if (updated.count !== 1) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before confirming.');
      await tx.orderStatusHistory.create({ data: { orderId: order.id, fromStatus: 'PENDING', toStatus: 'CONFIRMED', changeSource: input.overrideStock ? 'ADMIN_OVERRIDE' : 'USER', reason: input.overrideReason ?? null, actorUserId: user.id } });
      if (shortages.length) {
        const existing = await tx.recordWarning.findFirst({ where: { recordType: 'order', recordId: BigInt(order.id), warningCode: 'negative_stock', isActive: true } });
        if (!existing) await tx.recordWarning.create({ data: { recordType: 'order', recordId: BigInt(order.id), warningCode: 'negative_stock', severity: 'CRITICAL', message: `Stock override used at confirmation for ${shortages.map((item) => `${item.sku} short by ${item.shortBy}`).join(', ')}.`, createdBy: user.id } });
      }
      await tx.activityLog.create({ data: { actorId: user.id, action: 'order.confirmed', module: 'orders', referenceType: 'order', referenceId: orderId, reason: input.overrideReason ?? null, requestId, beforeJson: { status: 'PENDING', inventoryState: order.inventory_state, version: order.version }, afterJson: { status: 'CONFIRMED', inventoryState: 'RESERVED', shortages } } });
      const response = { id: orderId, internalStatus: 'confirmed', inventoryState: 'reserved', shortages, version: input.version + 1 };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'ORDER_CONFIRM_CONFLICT', 'The idempotency key or reservation conflicts with an existing operation.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
