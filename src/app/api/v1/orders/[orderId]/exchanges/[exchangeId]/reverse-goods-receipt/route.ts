import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string; exchangeId: string }> };
const schema = z.object({ version: z.number().int().positive(), receiptId: z.string().min(1), reason: z.string().trim().min(5).max(500), confirmation: z.literal(true) }).strict();
export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('exchanges.goods_receipt_override');
    if (!user.isAdministrator) throw new AppError(403, 'ADMINISTRATOR_REQUIRED', 'Only an Administrator can reverse an exchange goods receipt.');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a receipt, version, reason and confirmation.');
    const input = parsed.data; const { orderId, exchangeId } = await params; const digest = hashRequest(input); const scope = `exchange.reverse_goods:${user.id}:${orderId}:${exchangeId}:${input.receiptId}`;
    const result = await db.$transaction(async (tx) => {
      const prior = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (prior && prior.expiresAt > new Date()) { if (prior.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: prior.responseJson as object, replay: true }; }
      if (prior) await tx.idempotencyRecord.delete({ where: { id: prior.id } });
      const original = await tx.order.findUnique({ where: { publicId: orderId } });
      if (!original) throw new AppError(404, 'ORDER_NOT_FOUND', 'Original order not found.');
      const locked = await tx.$queryRaw<Array<{ version: number; store_id: number }>>`SELECT version, store_id FROM orders WHERE id = ${original.id} FOR UPDATE`;
      const current = locked[0];
      if (!current) throw new AppError(404, 'ORDER_NOT_FOUND', 'Original order not found.');
      if (current.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'The original order changed. Reload before reversing this receipt.', undefined, { currentVersion: current.version });
      const exchangeOrder = await tx.order.findFirst({ where: { publicId: exchangeId, exchangeOriginalOrderId: original.id, isExchangeOrder: true } });
      if (!exchangeOrder) throw new AppError(404, 'EXCHANGE_NOT_FOUND', 'Exchange order not found for this original order.');
      const receipt = await tx.exchangeGoodsReceipt.findFirst({ where: { publicId: input.receiptId, originalOrderId: original.id, exchangeOrderLink: { exchangeOrderId: exchangeOrder.id } }, include: { returnLine: true } });
      if (!receipt) throw new AppError(404, 'EXCHANGE_GOODS_RECEIPT_NOT_FOUND', 'Exchange goods receipt not found.');
      if (receipt.status !== 'PENDING_INSPECTION' || receipt.returnLine.quantityPendingInspection !== receipt.quantityReceived) throw new AppError(409, 'EXCHANGE_GOODS_ALREADY_RESOLVED', 'Only goods still fully in Pending Inspection can be reversed.');
      const sourceLine = await tx.orderLine.findUniqueOrThrow({ where: { id: receipt.originalOrderLineId }, select: { variantId: true } });
      await tx.$queryRaw`SELECT id FROM inventory_balances WHERE store_id = ${receipt.storeId} AND variant_id = ${sourceLine.variantId} FOR UPDATE`;
      const balance = await tx.inventoryBalance.findUniqueOrThrow({ where: { storeId_variantId: { storeId: receipt.storeId, variantId: sourceLine.variantId } } });
      if (balance.pendingInspection < receipt.quantityReceived) throw new AppError(409, 'PENDING_INSPECTION_STOCK_MISMATCH', 'Pending Inspection stock no longer contains the full receipt quantity.');
      await tx.inventoryBalance.update({ where: { id: balance.id }, data: { pendingInspection: { decrement: receipt.quantityReceived }, version: { increment: 1 } } });
      await tx.inventoryMovement.create({ data: { storeId: receipt.storeId, variantId: sourceLine.variantId, bucket: 'PENDING_INSPECTION', quantity: -receipt.quantityReceived, type: 'OVERRIDE_REVERSAL', referenceType: 'exchange_goods_receipt', referenceId: receipt.publicId, actorId: user.id, reason: input.reason } });
      await tx.returnLine.update({ where: { id: receipt.returnLineId }, data: { quantityPendingInspection: 0 } });
      await tx.exchangeGoodsReceipt.update({ where: { id: receipt.id }, data: { status: 'REVERSED', reversedAt: new Date(), reversedBy: user.id, reversalReason: input.reason } });
      const returnLines = await tx.returnLine.findMany({ where: { returnId: receipt.returnId }, select: { quantityPendingInspection: true } });
      if (returnLines.every((line) => line.quantityPendingInspection === 0)) {
        const receipts = await tx.exchangeGoodsReceipt.findMany({ where: { returnId: receipt.returnId }, select: { status: true } });
        await tx.orderReturn.update({ where: { id: receipt.returnId }, data: { status: receipts.some((item) => item.status === 'INSPECTED') ? 'INSPECTED' : 'CANCELLED' } });
      }
      const pending = await tx.returnLine.count({ where: { quantityPendingInspection: { gt: 0 }, return: { orderId: original.id } } });
      if (!pending) await tx.recordWarning.updateMany({ where: { recordType: 'order', recordId: BigInt(original.id), warningCode: 'pending_inspection', isActive: true }, data: { isActive: false, resolvedAt: new Date(), resolvedBy: user.id, resolutionNote: input.reason } });
      await tx.order.update({ where: { id: original.id }, data: { version: { increment: 1 } } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'exchange.goods_receipt_reversed', module: 'exchanges', referenceType: 'exchange_goods_receipt', referenceId: receipt.publicId, reason: input.reason, requestId, beforeJson: { status: 'pending_inspection', quantity: receipt.quantityReceived }, afterJson: { status: 'reversed', pending: false } } });
      const response = { id: receipt.publicId, status: 'reversed', quantity: receipt.quantityReceived, version: input.version + 1 };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'EXCHANGE_RECEIPT_REVERSAL_CONFLICT', 'This receipt reversal conflicts with another change.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
