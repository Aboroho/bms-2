import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { splitFinancialLine } from '@/backend/modules/orders/domain/line-split';
import { validateExchangeSelection } from '@/backend/modules/orders/domain/exchange';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string }> };
const schema = z.object({ version: z.number().int().positive(), lines: z.array(z.object({ orderLineId: z.string().min(1), quantity: z.number().int().positive().max(100000) }).strict()).min(1).max(100), note: z.string().trim().max(500).nullable().optional() }).strict();
export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('exchanges.manage');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the selected exchange lines and quantities.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data; const { orderId } = await params;
    const digest = hashRequest(input); const scope = `exchange.selection:${user.id}:${orderId}`;
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) { if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: previous.responseJson as object, replay: true }; }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const found = await tx.order.findUnique({ where: { publicId: orderId } });
      if (!found) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      const locked = await tx.$queryRaw<Array<{ version: number; store_id: number; status: string }>>`SELECT version, store_id, internal_status AS status FROM orders WHERE id = ${found.id} FOR UPDATE`;
      const current = locked[0];
      if (!current) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      if (current.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before selecting exchange items.', undefined, { currentVersion: current.version });
      if (!user.isAdministrator) { const store = await tx.store.findUnique({ where: { id: current.store_id }, select: { publicId: true } }); if (!store || !user.assignedStores.some((assigned) => assigned.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot exchange items for this store.'); }
      const activeNow = new Date();
      await tx.exchangeSelection.updateMany({ where: { originalOrderId: found.id, status: 'OPEN', expiresAt: { lte: activeNow } }, data: { status: 'EXPIRED' } });
      const ids = input.lines.map((line) => line.orderLineId);
      const dbLines = await tx.orderLine.findMany({ where: { publicId: { in: ids }, orderId: found.id }, orderBy: { id: 'asc' } });
      if (dbLines.length !== input.lines.length) throw new AppError(422, 'INVALID_EXCHANGE_LINE', 'One or more selected lines do not belong to this order.');
      const selectedIds = dbLines.map((line) => line.id);
      const activeLines = await tx.exchangeSelectionLine.findMany({ where: { originalOrderLineId: { in: selectedIds }, selection: { originalOrderId: found.id, status: 'OPEN', expiresAt: { gt: activeNow } } }, select: { originalOrderLineId: true } });
      if (activeLines.length) throw new AppError(409, 'EXCHANGE_LINE_RESERVED', 'One or more lines are held by another active exchange selection.');
      const validated = validateExchangeSelection(dbLines.map((line) => ({ lineId: line.publicId, quantity: line.quantity, status: line.lineStatus })), input.lines);
      const selection = await tx.exchangeSelection.create({ data: { originalOrderId: found.id, createdBy: user.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000) } });
      const resultLines: Array<{ orderLineId: string; quantity: number }> = [];
      for (const { line, quantity } of validated) {
        const source = dbLines.find((row) => row.publicId === line.lineId)!;
        let target = source;
        if (quantity < source.quantity) {
          const split = splitFinancialLine({ quantity: source.quantity, listUnitPrice: source.listUnitPrice.toFixed(2), unitPrice: source.unitPrice.toFixed(2), lineDiscountType: source.lineDiscountType, lineDiscountValue: source.lineDiscountValue?.toFixed(2) ?? null, lineDiscountTotal: source.lineDiscountTotal.toFixed(2), netLineAmount: source.netLineAmount.toFixed(2), costSnapshot: source.costSnapshot?.toFixed(2) ?? null, costSnapshotQuantity: source.costSnapshotQuantity }, quantity);
          await tx.orderLine.update({ where: { id: source.id }, data: { quantity: split.retained.quantity, lineDiscountValue: split.retained.lineDiscountValue, lineDiscountTotal: split.retained.lineDiscountTotal, netLineAmount: split.retained.netLineAmount, costSnapshotQuantity: split.retained.costSnapshotQuantity } });
          target = await tx.orderLine.create({ data: { orderId: source.orderId, variantId: source.variantId, productTitleSnapshot: source.productTitleSnapshot, productSkuSnapshot: source.productSkuSnapshot, variantSkuSnapshot: source.variantSkuSnapshot, variantLabelSnapshot: source.variantLabelSnapshot, quantity: split.split.quantity, lineStatus: 'DELIVERED', listUnitPrice: source.listUnitPrice, unitPrice: source.unitPrice, lineDiscountType: source.lineDiscountType, lineDiscountValue: split.split.lineDiscountValue, lineDiscountTotal: split.split.lineDiscountTotal, netLineAmount: split.split.netLineAmount, costSnapshot: source.costSnapshot, costSnapshotQuantity: split.split.costSnapshotQuantity, deliveredAt: source.deliveredAt, parentLineId: source.id, splitReason: 'exchange' } });
        }
        await tx.exchangeSelectionLine.create({ data: { selectionId: selection.id, originalOrderLineId: target.id, quantity } });
        resultLines.push({ orderLineId: target.publicId, quantity });
      }
      await tx.order.update({ where: { id: found.id }, data: { version: { increment: 1 } } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'exchange.selection_created', module: 'exchanges', referenceType: 'order', referenceId: found.publicId, reason: input.note ?? null, requestId, afterJson: { selectionId: selection.publicId, expiresAt: selection.expiresAt.toISOString(), lines: resultLines } } });
      const response = { id: selection.publicId, originalOrderId: found.publicId, expiresAt: selection.expiresAt.toISOString(), version: input.version + 1, lines: resultLines };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId, result.replay ? 200 : 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'EXCHANGE_SELECTION_CONFLICT', 'This exchange selection conflicts with another change. Reload and try again.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
