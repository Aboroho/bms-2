import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { splitFinancialLine } from '@/backend/modules/orders/domain/line-split';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string; exchangeId: string }> };
const schema = z.object({ version: z.number().int().positive(), receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), lines: z.array(z.object({ originalOrderLineId: z.string().min(1), quantity: z.number().int().positive().max(100000) }).strict()).min(1).max(100), confirmation: z.literal(true) }).strict();
function dateOnly(value: string) { const date = new Date(`${value}T00:00:00.000Z`); return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date; }
function businessDate() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('exchanges.manage');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Confirm receipt and check the original line quantities.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data; const receivedAt = dateOnly(input.receivedAt);
    if (!receivedAt || input.receivedAt > businessDate()) throw new AppError(422, 'INVALID_RECEIVED_DATE', 'Goods receipt date must be valid and cannot be in the future in the business timezone.');
    if (new Set(input.lines.map((line) => line.originalOrderLineId)).size !== input.lines.length) throw new AppError(422, 'DUPLICATE_EXCHANGE_GOODS_LINE', 'Each original exchange line may be selected once per receipt.');
    const { orderId, exchangeId } = await params; const digest = hashRequest(input); const scope = `exchange.receive_goods:${user.id}:${orderId}:${exchangeId}`;
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) { if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: previous.responseJson as object, replay: true }; }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const original = await tx.order.findUnique({ where: { publicId: orderId } });
      if (!original) throw new AppError(404, 'ORDER_NOT_FOUND', 'Original order not found.');
      const locked = await tx.$queryRaw<Array<{ version: number; store_id: number; status: string }>>`SELECT version, store_id, internal_status AS status FROM orders WHERE id = ${original.id} FOR UPDATE`;
      const current = locked[0];
      if (!current) throw new AppError(404, 'ORDER_NOT_FOUND', 'Original order not found.');
      if (current.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'The original order changed. Reload before receiving exchange goods.', undefined, { currentVersion: current.version });
      if (!user.isAdministrator) { const store = await tx.store.findUnique({ where: { id: current.store_id }, select: { publicId: true } }); if (!store || !user.assignedStores.some((assigned) => assigned.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot receive goods for the original order store.'); }
      const exchangeOrder = await tx.order.findFirst({ where: { publicId: exchangeId, exchangeOriginalOrderId: original.id, isExchangeOrder: true } });
      if (!exchangeOrder) throw new AppError(404, 'EXCHANGE_NOT_FOUND', 'Exchange order not found for this original order.');
      const links = await tx.exchangeOrderLink.findMany({ where: { exchangeOrderId: exchangeOrder.id, status: { in: ['PROCESSING', 'EXCHANGED'] } }, include: { originalOrderLine: true } });
      const linkByLine = new Map(links.map((link) => [link.originalOrderLine.publicId, link]));
      const chosen = input.lines.map((selection) => {
        const link = linkByLine.get(selection.originalOrderLineId);
        if (!link) throw new AppError(404, 'EXCHANGE_LINE_NOT_FOUND', 'One or more original lines are not covered by this exchange.');
        return { link, selection };
      });
      for (const { link } of chosen) await tx.$queryRaw`SELECT id FROM order_lines WHERE id = ${link.originalOrderLineId} FOR UPDATE`;
      for (const { link, selection } of chosen) {
        const receipts = await tx.exchangeGoodsReceipt.aggregate({ where: { exchangeOrderLinkId: link.id, status: { not: 'REVERSED' } }, _sum: { quantityReceived: true } });
        const alreadyReceived = receipts._sum.quantityReceived ?? 0;
        const line = await tx.orderLine.findUniqueOrThrow({ where: { id: link.originalOrderLineId } });
        if (!['EXCHANGE_PROCESSING', 'EXCHANGED'].includes(line.lineStatus?.toUpperCase() ?? '') || selection.quantity > line.quantity || selection.quantity + alreadyReceived > link.quantity) throw new AppError(409, 'EXCHANGE_GOODS_QUANTITY_INVALID', `${line.variantSkuSnapshot} does not have that many unreceived exchange units.`);
      }
      const sequence = await tx.systemSequence.upsert({ where: { key: 'exchange_goods' }, create: { key: 'exchange_goods', value: 1 }, update: { value: { increment: 1 } } });
      const receiptNumber = `EXG-${String(sequence.value).padStart(6, '0')}`;
      const returnRecord = await tx.orderReturn.create({ data: { returnNumber: receiptNumber, orderId: original.id, reasonCode: 'exchange_goods', returnType: 'EXCHANGE_GOODS', status: 'INSPECTION_PENDING', note: `Original goods received for exchange ${exchangeOrder.number}`, startedBy: user.id, receivedAt, receivedBy: user.id } });
      let totalReceived = 0;
      for (const { link, selection } of chosen) {
        const source = await tx.orderLine.findUniqueOrThrow({ where: { id: link.originalOrderLineId } });
        let receivedLineId = source.id;
        if (selection.quantity < source.quantity) {
          const split = splitFinancialLine({ quantity: source.quantity, listUnitPrice: source.listUnitPrice.toFixed(2), unitPrice: source.unitPrice.toFixed(2), lineDiscountType: source.lineDiscountType, lineDiscountValue: source.lineDiscountValue?.toFixed(2) ?? null, lineDiscountTotal: source.lineDiscountTotal.toFixed(2), netLineAmount: source.netLineAmount.toFixed(2), costSnapshot: source.costSnapshot?.toFixed(2) ?? null, costSnapshotQuantity: source.costSnapshotQuantity }, selection.quantity);
          await tx.orderLine.update({ where: { id: source.id }, data: { quantity: split.retained.quantity, lineDiscountValue: split.retained.lineDiscountValue, lineDiscountTotal: split.retained.lineDiscountTotal, netLineAmount: split.retained.netLineAmount, costSnapshotQuantity: split.retained.costSnapshotQuantity } });
          const receivedLine = await tx.orderLine.create({ data: { orderId: source.orderId, variantId: source.variantId, productTitleSnapshot: source.productTitleSnapshot, productSkuSnapshot: source.productSkuSnapshot, variantSkuSnapshot: source.variantSkuSnapshot, variantLabelSnapshot: source.variantLabelSnapshot, quantity: split.split.quantity, lineStatus: source.lineStatus, inspectionStatus: 'PENDING', listUnitPrice: source.listUnitPrice, unitPrice: source.unitPrice, lineDiscountType: source.lineDiscountType, lineDiscountValue: split.split.lineDiscountValue, lineDiscountTotal: split.split.lineDiscountTotal, netLineAmount: split.split.netLineAmount, costSnapshot: source.costSnapshot, costSnapshotQuantity: split.split.costSnapshotQuantity, deliveredAt: source.deliveredAt, parentLineId: source.id, splitReason: 'exchange_goods' } });
          receivedLineId = receivedLine.id;
        } else await tx.orderLine.update({ where: { id: source.id }, data: { inspectionStatus: 'PENDING' } });
        await tx.inventoryBalance.upsert({ where: { storeId_variantId: { storeId: current.store_id, variantId: source.variantId } }, update: {}, create: { storeId: current.store_id, variantId: source.variantId } });
        await tx.$queryRaw`SELECT id FROM inventory_balances WHERE store_id = ${current.store_id} AND variant_id = ${source.variantId} FOR UPDATE`;
        const returnLine = await tx.returnLine.create({ data: { returnId: returnRecord.id, orderLineId: receivedLineId, quantityExpected: selection.quantity, quantityReceived: selection.quantity, quantityPendingInspection: selection.quantity, reasonCode: 'exchange_goods' } });
        await tx.exchangeGoodsReceipt.create({ data: { exchangeOrderLinkId: link.id, returnId: returnRecord.id, returnLineId: returnLine.id, originalOrderId: original.id, originalOrderLineId: receivedLineId, storeId: current.store_id, quantityReceived: selection.quantity, receivedAt, receivedBy: user.id } });
        await tx.inventoryMovement.create({ data: { storeId: current.store_id, variantId: source.variantId, bucket: 'PENDING_INSPECTION', quantity: selection.quantity, type: 'EXCHANGE_RECEIPT', referenceType: 'return', referenceId: returnRecord.publicId, actorId: user.id } });
        await tx.inventoryBalance.update({ where: { storeId_variantId: { storeId: current.store_id, variantId: source.variantId } }, data: { pendingInspection: { increment: selection.quantity }, version: { increment: 1 } } });
        totalReceived += selection.quantity;
      }
      const warning = await tx.recordWarning.findFirst({ where: { recordType: 'order', recordId: BigInt(original.id), warningCode: 'pending_inspection', isActive: true } });
      if (!warning) await tx.recordWarning.create({ data: { recordType: 'order', recordId: BigInt(original.id), warningCode: 'pending_inspection', severity: 'WARNING', message: `Exchange goods ${receiptNumber} are awaiting inspection.`, createdBy: user.id } });
      await tx.order.update({ where: { id: original.id }, data: { version: { increment: 1 } } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'exchange.goods_received', module: 'exchanges', referenceType: 'order', referenceId: original.publicId, requestId, afterJson: { exchangeOrderId: exchangeOrder.publicId, exchangeOrderNumber: exchangeOrder.number, receiptId: returnRecord.publicId, receiptNumber, receivedAt: receivedAt.toISOString(), quantity: totalReceived, status: 'inspection_pending' } } });
      const response = { id: returnRecord.publicId, receiptNumber, exchangeOrderId: exchangeOrder.publicId, status: 'inspection_pending', receivedAt: input.receivedAt, quantityReceived: totalReceived, version: input.version + 1 };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId, result.replay ? 200 : 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'EXCHANGE_GOODS_RECEIPT_CONFLICT', 'This exchange goods receipt conflicts with another change. Reload and try again.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
