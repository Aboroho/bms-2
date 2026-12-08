import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { splitFinancialLine } from '@/backend/modules/orders/domain/line-split';
import { deriveOrderStatus } from '@/backend/modules/orders/domain/lifecycle';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string }> };
const schema = z.object({ version: z.number().int().positive(), reason: z.string().trim().min(1).max(60), note: z.string().trim().max(500).nullable().optional(), lines: z.array(z.object({ orderLineId: z.string().min(1), quantity: z.number().int().positive().max(100000) }).strict()).min(1).max(100) }).strict();

export async function GET(_request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('orders.view'); const { orderId } = await params;
    const order = await db.order.findUnique({
      where: { publicId: orderId },
      include: {
        store: { select: { publicId: true } },
        returns: {
          include: {
            lines: {
              include: {
                orderLine: { select: { publicId: true, variantSkuSnapshot: true, productTitleSnapshot: true } },
                inspectionLines: { include: { orderLine: { select: { publicId: true } } } },
              },
            },
            inspections: { include: { inspector: { select: { name: true } } }, orderBy: { inspectedAt: 'desc' } },
            starter: { select: { name: true } },
            receiver: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    if (!user.isAdministrator && !user.assignedStores.some((store) => store.id === order.store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot view returns for this order.');
    const reasonOptions = await db.settingOption.findMany({ where: { settingGroup: 'return_reasons', isActive: true }, orderBy: { sortOrder: 'asc' }, select: { code: true, label: true } });
    const movements = await db.inventoryMovement.findMany({ where: { referenceType: 'return', referenceId: { in: order.returns.map((record) => record.publicId) } }, select: { publicId: true, referenceId: true, type: true, bucket: true, quantity: true, createdAt: true }, orderBy: { createdAt: 'asc' } });
    return success({ reasonOptions, movements: movements.map((movement) => ({ id: movement.publicId, returnId: movement.referenceId, type: movement.type.toLowerCase(), bucket: movement.bucket.toLowerCase(), quantity: movement.quantity, createdAt: movement.createdAt.toISOString() })), returns: order.returns.map((record) => ({ id: record.publicId, returnNumber: record.returnNumber, reasonCode: record.reasonCode, returnType: record.returnType.toLowerCase(), note: record.note, status: record.status.toLowerCase(), startedAt: record.startedAt.toISOString(), startedBy: record.starter?.name ?? 'System', receivedAt: record.receivedAt?.toISOString() ?? null, receivedBy: record.receiver?.name ?? null, lines: record.lines.map((line) => ({ id: line.id, orderLineId: line.orderLine.publicId, sku: line.orderLine.variantSkuSnapshot, productTitle: line.orderLine.productTitleSnapshot, quantityExpected: line.quantityExpected, quantityReceived: line.quantityReceived, quantityPendingInspection: line.quantityPendingInspection, quantityRestocked: line.quantityRestocked, quantityDamaged: line.quantityDamaged, reasonCode: line.reasonCode, inspections: line.inspectionLines.map((inspection) => ({ orderLineId: inspection.orderLine.publicId, restockedQuantity: inspection.restockedQuantity, damagedQuantity: inspection.damagedQuantity, note: inspection.note })) })), inspections: record.inspections.map((inspection) => ({ id: inspection.publicId, note: inspection.note, inspectedAt: inspection.inspectedAt.toISOString(), inspectedBy: inspection.inspector?.name ?? 'System' })) })) }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('returns.manage');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the return quantities and reason.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data; const { orderId } = await params;
    if (new Set(input.lines.map((line) => line.orderLineId)).size !== input.lines.length) throw new AppError(422, 'DUPLICATE_RETURN_LINE', 'Each order line may appear only once in a return.');
    const digest = hashRequest(input); const scope = `order.return:${user.id}:${orderId}`;
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) { if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: previous.responseJson as object, replay: true }; }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const found = await tx.order.findUnique({ where: { publicId: orderId } });
      if (!found) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      const locked = await tx.$queryRaw<Array<{ status: string; version: number; store_id: number }>>`SELECT internal_status AS status, version, store_id FROM orders WHERE id = ${found.id} FOR UPDATE`;
      const current = locked[0];
      if (!current) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      if (!user.isAdministrator) { const store = await tx.store.findUnique({ where: { id: current.store_id }, select: { publicId: true } }); if (!store || !user.assignedStores.some((assigned) => assigned.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot create returns for this store.'); }
      if (current.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before starting a return.', undefined, { currentVersion: current.version });
      if (!['DISPATCHED', 'DELIVERED', 'PARTIALLY_DELIVERED', 'RETURN_PROCESSING'].includes(current.status)) throw new AppError(409, 'ORDER_NOT_RETURNABLE', 'Returns can only be started after dispatch.');
      const reason = await tx.settingOption.findFirst({ where: { settingGroup: 'return_reasons', code: input.reason, isActive: true } });
      if (!reason) throw new AppError(422, 'INVALID_RETURN_REASON', 'Select an active return reason.');
      if (reason.code === 'other' && !input.note?.trim()) throw new AppError(422, 'RETURN_NOTE_REQUIRED', 'Add a note when the return reason is Other.');
      const lineIds = input.lines.map((line) => line.orderLineId);
      const dbLines = await tx.orderLine.findMany({ where: { publicId: { in: lineIds }, orderId: found.id }, orderBy: { variantId: 'asc' } });
      if (dbLines.length !== input.lines.length) throw new AppError(422, 'INVALID_ORDER_LINE', 'One or more selected lines do not belong to this order.');
      const lineMap = new Map(dbLines.map((line) => [line.publicId, line]));
      for (const selection of input.lines) {
        const line = lineMap.get(selection.orderLineId)!;
        const status = line.lineStatus?.toUpperCase() ?? current.status;
        if (!['DISPATCHED', 'DELIVERED'].includes(status)) throw new AppError(409, 'LINE_NOT_RETURNABLE', `${line.variantSkuSnapshot} is not eligible for return.`);
        if (selection.quantity > line.quantity) throw new AppError(422, 'RETURN_QUANTITY_EXCEEDS_LINE', `${line.variantSkuSnapshot} return quantity exceeds the eligible quantity.`);
      }
      const sequence = await tx.systemSequence.upsert({ where: { key: 'return' }, create: { key: 'return', value: 1 }, update: { value: { increment: 1 } } });
      const returnNumber = `RET-${String(sequence.value).padStart(6, '0')}`;
      const returnRecord = await tx.orderReturn.create({ data: { returnNumber, orderId: found.id, reasonCode: reason.code, note: input.note ?? null, startedBy: user.id } });
      for (const selection of input.lines) {
        const source = lineMap.get(selection.orderLineId)!;
        const status = source.lineStatus?.toUpperCase() ?? current.status;
        let targetLineId = source.id;
        if (selection.quantity < source.quantity) {
          const split = splitFinancialLine({ quantity: source.quantity, listUnitPrice: source.listUnitPrice.toFixed(2), unitPrice: source.unitPrice.toFixed(2), lineDiscountType: source.lineDiscountType, lineDiscountValue: source.lineDiscountValue?.toFixed(2) ?? null, lineDiscountTotal: source.lineDiscountTotal.toFixed(2), netLineAmount: source.netLineAmount.toFixed(2), costSnapshot: source.costSnapshot?.toFixed(2) ?? null, costSnapshotQuantity: source.costSnapshotQuantity }, selection.quantity);
          const retained = split.retained;
          await tx.orderLine.update({ where: { id: source.id }, data: { quantity: retained.quantity, lineDiscountValue: retained.lineDiscountValue, lineDiscountTotal: retained.lineDiscountTotal, netLineAmount: retained.netLineAmount, costSnapshotQuantity: retained.costSnapshotQuantity } });
          const created = await tx.orderLine.create({ data: { orderId: source.orderId, variantId: source.variantId, productTitleSnapshot: source.productTitleSnapshot, productSkuSnapshot: source.productSkuSnapshot, variantSkuSnapshot: source.variantSkuSnapshot, variantLabelSnapshot: source.variantLabelSnapshot, quantity: split.split.quantity, lineStatus: 'RETURN_PROCESSING', listUnitPrice: source.listUnitPrice, unitPrice: source.unitPrice, lineDiscountType: source.lineDiscountType, lineDiscountValue: split.split.lineDiscountValue, lineDiscountTotal: split.split.lineDiscountTotal, netLineAmount: split.split.netLineAmount, costSnapshot: source.costSnapshot, costSnapshotQuantity: split.split.costSnapshotQuantity, parentLineId: source.id, splitReason: 'return' } });
          targetLineId = created.id;
        } else await tx.orderLine.update({ where: { id: source.id }, data: { lineStatus: 'RETURN_PROCESSING' } });
        await tx.returnLine.create({ data: { returnId: returnRecord.id, orderLineId: targetLineId, quantityExpected: selection.quantity, reasonCode: reason.code } });
        await tx.orderStatusHistory.create({ data: { orderId: found.id, orderLineId: targetLineId, fromStatus: status, toStatus: 'RETURN_PROCESSING', changeSource: 'USER', reason: input.note ?? reason.label, actorUserId: user.id } });
      }
      const freshLines = await tx.orderLine.findMany({ where: { orderId: found.id }, select: { lineStatus: true, inspectionStatus: true } });
      const nextStatus = deriveOrderStatus(freshLines.map((line) => ({ status: line.lineStatus ?? current.status, inspectionStatus: line.inspectionStatus })));
      await tx.order.update({ where: { id: found.id }, data: { status: nextStatus, version: { increment: 1 } } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'order.return_started', module: 'returns', referenceType: 'order', referenceId: orderId, reason: input.note ?? reason.label, requestId, beforeJson: { status: current.status, version: current.version }, afterJson: { status: nextStatus, returnId: returnRecord.publicId, returnNumber, lines: input.lines } } });
      const response = { id: returnRecord.publicId, returnNumber, status: 'processing', orderStatus: nextStatus.toLowerCase(), version: input.version + 1 };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId, result.replay ? 200 : 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'RETURN_START_CONFLICT', 'This return conflicts with another change. Reload the order and try again.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
