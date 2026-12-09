import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { deriveOrderStatus } from '@/backend/modules/orders/domain/lifecycle';
import { splitFinancialLine } from '@/backend/modules/orders/domain/line-split';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string; lineId: string }> };
const schema = z.object({ version: z.number().int().positive(), status: z.literal('delivered'), quantity: z.number().int().positive().optional(), confirmation: z.literal(true) }).strict();
export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('orders.line_status');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Confirm delivery and provide the current order version.');
    const input = parsed.data; const { orderId, lineId } = await params; const digest = hashRequest(input); const scope = `order.line_status:${user.id}:${orderId}:${lineId}`;
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) { if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: previous.responseJson as object, replay: true }; }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const order = await tx.order.findUnique({ where: { publicId: orderId } });
      if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      const locked = await tx.$queryRaw<Array<{ version: number; status: string; store_id: number }>>`SELECT version, internal_status AS status, store_id FROM orders WHERE id = ${order.id} FOR UPDATE`;
      const current = locked[0];
      if (!current) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      if (!user.isAdministrator) { const store = await tx.store.findUnique({ where: { id: current.store_id }, select: { publicId: true } }); if (!store || !user.assignedStores.some((assigned) => assigned.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot update orders for this store.'); }
      if (current.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before marking delivery.', undefined, { currentVersion: current.version });
      const line = await tx.orderLine.findFirst({ where: { publicId: lineId, orderId: order.id } });
      if (!line) throw new AppError(404, 'ORDER_LINE_NOT_FOUND', 'Order line not found.');
      if (line.lineStatus?.toUpperCase() !== 'DISPATCHED') throw new AppError(409, 'LINE_NOT_DISPATCHED', 'Only a dispatched line can be marked delivered.');
      const now = new Date(); const deliveredQuantity = input.quantity ?? line.quantity;
      if (deliveredQuantity > line.quantity) throw new AppError(422, 'DELIVERY_QUANTITY_INVALID', 'Delivered quantity cannot exceed the remaining dispatched quantity.');
      let deliveredLineId = line.id; let deliveredPublicId = line.publicId;
      if (deliveredQuantity < line.quantity) {
        const split = splitFinancialLine({ quantity: line.quantity, listUnitPrice: line.listUnitPrice.toFixed(2), unitPrice: line.unitPrice.toFixed(2), lineDiscountType: line.lineDiscountType, lineDiscountValue: line.lineDiscountValue?.toFixed(2) ?? null, lineDiscountTotal: line.lineDiscountTotal.toFixed(2), netLineAmount: line.netLineAmount.toFixed(2), costSnapshot: line.costSnapshot?.toFixed(2) ?? null, costSnapshotQuantity: line.costSnapshotQuantity }, deliveredQuantity);
        await tx.orderLine.update({ where: { id: line.id }, data: { quantity: split.retained.quantity, lineDiscountValue: split.retained.lineDiscountValue, lineDiscountTotal: split.retained.lineDiscountTotal, netLineAmount: split.retained.netLineAmount, costSnapshotQuantity: split.retained.costSnapshotQuantity } });
        const deliveredLine = await tx.orderLine.create({ data: { orderId: order.id, variantId: line.variantId, productTitleSnapshot: line.productTitleSnapshot, productSkuSnapshot: line.productSkuSnapshot, variantSkuSnapshot: line.variantSkuSnapshot, variantLabelSnapshot: line.variantLabelSnapshot, quantity: split.split.quantity, lineStatus: 'DELIVERED', inspectionStatus: line.inspectionStatus, listUnitPrice: line.listUnitPrice, unitPrice: line.unitPrice, lineDiscountType: line.lineDiscountType, lineDiscountValue: split.split.lineDiscountValue, lineDiscountTotal: split.split.lineDiscountTotal, netLineAmount: split.split.netLineAmount, costSnapshot: line.costSnapshot, costSnapshotQuantity: split.split.costSnapshotQuantity, deliveredAt: now, parentLineId: line.id, splitReason: 'delivery' } });
        deliveredLineId = deliveredLine.id; deliveredPublicId = deliveredLine.publicId;
      } else {
        await tx.orderLine.update({ where: { id: line.id }, data: { lineStatus: 'DELIVERED', deliveredAt: now } });
      }
      await tx.orderStatusHistory.create({ data: { orderId: order.id, orderLineId: deliveredLineId, fromStatus: 'DISPATCHED', toStatus: 'DELIVERED', changeSource: 'USER', reason: deliveredQuantity < line.quantity ? `Partial delivery recorded: ${deliveredQuantity} of ${line.quantity} units.` : 'Marked delivered by staff', actorUserId: user.id } });
      const lines = await tx.orderLine.findMany({ where: { orderId: order.id }, select: { lineStatus: true, inspectionStatus: true } });
      const nextStatus = deriveOrderStatus(lines.map((item) => ({ status: item.lineStatus, inspectionStatus: item.inspectionStatus })));
      await tx.order.update({ where: { id: order.id }, data: { status: nextStatus, version: { increment: 1 } } });
      if (nextStatus === 'DELIVERED' && order.isExchangeOrder) {
        const links = await tx.exchangeOrderLink.findMany({ where: { exchangeOrderId: order.id, status: 'PROCESSING' }, orderBy: { originalOrderId: 'asc' } });
        const originalIds = [...new Set(links.map((link) => link.originalOrderId))].sort((a, b) => a - b);
        for (const originalId of originalIds) await tx.$queryRaw`SELECT id FROM orders WHERE id = ${originalId} FOR UPDATE`;
        for (const link of links) {
          await tx.orderLine.updateMany({ where: { id: link.originalOrderLineId, lineStatus: 'EXCHANGE_PROCESSING' }, data: { lineStatus: 'EXCHANGED' } });
          await tx.exchangeOrderLink.update({ where: { id: link.id }, data: { status: 'EXCHANGED', completedAt: now } });
          await tx.orderStatusHistory.create({ data: { orderId: link.originalOrderId, orderLineId: link.originalOrderLineId, fromStatus: 'EXCHANGE_PROCESSING', toStatus: 'EXCHANGED', changeSource: 'USER', reason: `Exchange order ${order.number} delivered`, actorUserId: user.id } });
        }
        for (const originalId of originalIds) {
          const originalLines = await tx.orderLine.findMany({ where: { orderId: originalId }, select: { lineStatus: true, inspectionStatus: true } });
          const originalStatus = deriveOrderStatus(originalLines.map((item) => ({ status: item.lineStatus, inspectionStatus: item.inspectionStatus })));
          await tx.order.update({ where: { id: originalId }, data: { status: originalStatus, version: { increment: 1 } } });
        }
      }
      await tx.activityLog.create({ data: { actorId: user.id, action: 'order.line_marked_delivered', module: 'orders', referenceType: 'order', referenceId: orderId, requestId, afterJson: { lineId, deliveredLineId: deliveredPublicId, deliveredQuantity, status: 'delivered', orderStatus: nextStatus } } });
      const response = { id: orderId, lineId: deliveredPublicId, sourceLineId: lineId, deliveredQuantity, lineStatus: 'delivered', internalStatus: nextStatus.toLowerCase(), version: input.version + 1 };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId, result.replay ? 200 : 200);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'ORDER_LINE_STATUS_CONFLICT', 'This delivery update conflicts with another change. Reload and try again.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
