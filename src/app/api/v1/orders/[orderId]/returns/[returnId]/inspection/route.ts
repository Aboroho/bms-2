import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { splitFinancialLine } from '@/backend/modules/orders/domain/line-split';
import { deriveOrderStatus } from '@/backend/modules/orders/domain/lifecycle';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string; returnId: string }> };
const schema = z.object({ version: z.number().int().positive(), note: z.string().trim().max(500).nullable().optional(), confirmation: z.literal(true), lines: z.array(z.object({ orderLineId: z.string().min(1), restockedQuantity: z.number().int().min(0).max(100000), damagedQuantity: z.number().int().min(0).max(100000) }).strict()).min(1).max(100) }).strict();

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('returns.inspect');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the inspection quantities.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data; const { orderId, returnId } = await params;
    if (new Set(input.lines.map((line) => line.orderLineId)).size !== input.lines.length) throw new AppError(422, 'DUPLICATE_INSPECTION_LINE', 'Each returned line may appear only once in an inspection.');
    const digest = hashRequest(input); const scope = `return.inspect:${user.id}:${orderId}:${returnId}`;
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) { if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: previous.responseJson as object, replay: true }; }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const found = await tx.order.findUnique({ where: { publicId: orderId } });
      if (!found) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      const locked = await tx.$queryRaw<Array<{ version: number; store_id: number; status: string }>>`SELECT version, store_id, internal_status AS status FROM orders WHERE id = ${found.id} FOR UPDATE`;
      const current = locked[0];
      if (!current) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      if (current.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before inspecting.', undefined, { currentVersion: current.version });
      if (!user.isAdministrator) { const store = await tx.store.findUnique({ where: { id: current.store_id }, select: { publicId: true } }); if (!store || !user.assignedStores.some((assigned) => assigned.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot inspect returns for this store.'); }
      const record = await tx.orderReturn.findFirst({ where: { publicId: returnId, orderId: found.id }, include: { lines: { include: { orderLine: true } } } });
      if (!record || !['INSPECTION_PENDING', 'PARTIALLY_INSPECTED'].includes(record.status)) throw new AppError(409, 'RETURN_NOT_INSPECTABLE', 'This return has no goods awaiting inspection.');
      const returnLines = new Map(record.lines.map((line) => [line.orderLine.publicId, line]));
      const selected = input.lines.map((selection) => {
        const line = returnLines.get(selection.orderLineId);
        if (!line) throw new AppError(404, 'RETURN_LINE_NOT_FOUND', 'One or more selected lines are not part of this return.');
        const total = selection.restockedQuantity + selection.damagedQuantity;
        if (total <= 0 || total !== line.quantityPendingInspection) throw new AppError(422, 'INSPECTION_QUANTITY_MISMATCH', `${line.orderLine.variantSkuSnapshot} restocked and damaged quantities must equal the units awaiting inspection.`);
        return { line, selection };
      });
      const variants = [...new Set(selected.map(({ line }) => line.orderLine.variantId))].sort((a, b) => a - b);
      for (const variantId of variants) await tx.$queryRaw`SELECT id FROM inventory_balances WHERE store_id = ${current.store_id} AND variant_id = ${variantId} FOR UPDATE`;
      const inspection = await tx.returnInspection.create({ data: { returnId: record.id, note: input.note ?? null, inspectedBy: user.id } });
      let totalRestocked = 0; let totalDamaged = 0;
      for (const { line, selection } of selected) {
        const restocked = selection.restockedQuantity; const damaged = selection.damagedQuantity; const quantity = restocked + damaged;
        totalRestocked += restocked; totalDamaged += damaged;
        const restockedLineId = line.orderLineId; let damagedLineId = line.orderLineId;
        const source = line.orderLine;
        if (restocked && damaged) {
          const split = splitFinancialLine({ quantity: source.quantity, listUnitPrice: source.listUnitPrice.toFixed(2), unitPrice: source.unitPrice.toFixed(2), lineDiscountType: source.lineDiscountType, lineDiscountValue: source.lineDiscountValue?.toFixed(2) ?? null, lineDiscountTotal: source.lineDiscountTotal.toFixed(2), netLineAmount: source.netLineAmount.toFixed(2), costSnapshot: source.costSnapshot?.toFixed(2) ?? null, costSnapshotQuantity: source.costSnapshotQuantity }, restocked);
          const outcomeLineStatus = record.returnType === 'CUSTOMER_RETURN' ? 'RETURNED' : source.lineStatus;
          await tx.orderLine.update({ where: { id: source.id }, data: { quantity: split.split.quantity, lineDiscountValue: split.split.lineDiscountValue, lineDiscountTotal: split.split.lineDiscountTotal, netLineAmount: split.split.netLineAmount, costSnapshotQuantity: split.split.costSnapshotQuantity, lineStatus: outcomeLineStatus, inspectionStatus: 'RESTOCKED' } });
          const damagedLine = await tx.orderLine.create({ data: { orderId: source.orderId, variantId: source.variantId, productTitleSnapshot: source.productTitleSnapshot, productSkuSnapshot: source.productSkuSnapshot, variantSkuSnapshot: source.variantSkuSnapshot, variantLabelSnapshot: source.variantLabelSnapshot, quantity: split.retained.quantity, lineStatus: outcomeLineStatus, listUnitPrice: source.listUnitPrice, unitPrice: source.unitPrice, lineDiscountType: source.lineDiscountType, lineDiscountValue: split.retained.lineDiscountValue, lineDiscountTotal: split.retained.lineDiscountTotal, netLineAmount: split.retained.netLineAmount, costSnapshot: source.costSnapshot, costSnapshotQuantity: split.retained.costSnapshotQuantity, parentLineId: source.id, splitReason: 'inspection', inspectionStatus: 'DAMAGED' } });
          damagedLineId = damagedLine.id;
        } else await tx.orderLine.update({ where: { id: source.id }, data: { lineStatus: record.returnType === 'CUSTOMER_RETURN' ? 'RETURNED' : source.lineStatus, inspectionStatus: restocked ? 'RESTOCKED' : 'DAMAGED' } });
        await tx.returnInspectionLine.createMany({ data: [
          ...(restocked ? [{ inspectionId: inspection.id, returnLineId: line.id, orderLineId: restockedLineId, restockedQuantity: restocked, damagedQuantity: 0, note: input.note ?? null }] : []),
          ...(damaged ? [{ inspectionId: inspection.id, returnLineId: line.id, orderLineId: damagedLineId, restockedQuantity: 0, damagedQuantity: damaged, note: input.note ?? null }] : []),
        ] });
        await tx.returnLine.update({ where: { id: line.id }, data: { quantityPendingInspection: 0, quantityRestocked: { increment: restocked }, quantityDamaged: { increment: damaged } } });
        if (record.returnType === 'EXCHANGE_GOODS') await tx.exchangeGoodsReceipt.updateMany({ where: { returnLineId: line.id, status: 'PENDING_INSPECTION' }, data: { status: 'INSPECTED' } });
        if (restocked) {
          await tx.inventoryMovement.createMany({ data: [
            { storeId: current.store_id, variantId: source.variantId, bucket: 'PENDING_INSPECTION', quantity: -restocked, type: 'INSPECTION_RESTOCK', referenceType: 'return', referenceId: record.publicId, actorId: user.id },
            { storeId: current.store_id, variantId: source.variantId, bucket: 'ON_HAND', quantity: restocked, type: 'INSPECTION_RESTOCK', referenceType: 'return', referenceId: record.publicId, actorId: user.id },
          ] });
        }
        if (damaged) {
          await tx.inventoryMovement.createMany({ data: [
            { storeId: current.store_id, variantId: source.variantId, bucket: 'PENDING_INSPECTION', quantity: -damaged, type: 'INSPECTION_DAMAGED', referenceType: 'return', referenceId: record.publicId, actorId: user.id },
            { storeId: current.store_id, variantId: source.variantId, bucket: 'DAMAGED', quantity: damaged, type: 'INSPECTION_DAMAGED', referenceType: 'return', referenceId: record.publicId, actorId: user.id },
          ] });
        }
        void quantity;
      }
      for (const variantId of variants) {
        const balance = await tx.inventoryBalance.findUniqueOrThrow({ where: { storeId_variantId: { storeId: current.store_id, variantId } } });
        const selectedQuantity = selected.filter(({ line }) => line.orderLine.variantId === variantId).reduce((sum, { selection }) => sum + selection.restockedQuantity + selection.damagedQuantity, 0);
        const selectedRestocked = selected.filter(({ line }) => line.orderLine.variantId === variantId).reduce((sum, { selection }) => sum + selection.restockedQuantity, 0);
        const selectedDamaged = selectedQuantity - selectedRestocked;
        if (balance.pendingInspection < selectedQuantity) throw new AppError(409, 'INSPECTION_STOCK_MISMATCH', 'Pending inspection stock does not match the return record.');
        await tx.inventoryBalance.update({ where: { id: balance.id }, data: { pendingInspection: { decrement: selectedQuantity }, onHand: { increment: selectedRestocked }, damaged: { increment: selectedDamaged }, version: { increment: 1 } } });
      }
      const pending = await tx.returnLine.count({ where: { quantityPendingInspection: { gt: 0 }, return: { orderId: found.id } } });
      const recordStatus = pending ? 'PARTIALLY_INSPECTED' : 'INSPECTED';
      await tx.orderReturn.update({ where: { id: record.id }, data: { status: recordStatus } });
      const freshLines = await tx.orderLine.findMany({ where: { orderId: found.id }, select: { lineStatus: true, inspectionStatus: true } });
      const nextStatus = deriveOrderStatus(freshLines.map((line) => ({ status: line.lineStatus ?? current.status, inspectionStatus: line.inspectionStatus })));
      await tx.order.update({ where: { id: found.id }, data: { status: nextStatus, version: { increment: 1 } } });
      if (!pending) await tx.recordWarning.updateMany({ where: { recordType: 'order', recordId: BigInt(found.id), warningCode: 'pending_inspection', isActive: true }, data: { isActive: false, resolvedAt: new Date(), resolvedBy: user.id, resolutionNote: input.note ?? 'Inspection completed.' } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'return.inspected', module: 'returns', referenceType: 'return', referenceId: record.publicId, reason: input.note ?? null, requestId, afterJson: { inspectionId: inspection.publicId, restocked: totalRestocked, damaged: totalDamaged, status: recordStatus, orderStatus: nextStatus } } });
      const response = { id: record.publicId, status: recordStatus.toLowerCase(), restockedQuantity: totalRestocked, damagedQuantity: totalDamaged, orderStatus: nextStatus.toLowerCase(), version: input.version + 1 };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'RETURN_INSPECTION_CONFLICT', 'This return inspection conflicts with another operation. Reload before trying again.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
