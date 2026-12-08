import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { deriveOrderStatus } from '@/backend/modules/orders/domain/lifecycle';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string; returnId: string }> };
const schema = z.object({ version: z.number().int().positive(), receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), confirmation: z.literal(true) }).strict();
function dateOnly(value: string) { const date = new Date(`${value}T00:00:00.000Z`); return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date; }
function businessDate() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('returns.manage');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Confirm physical receipt and enter its date.');
    const input = parsed.data; const receivedAt = dateOnly(input.receivedAt);
    if (!receivedAt || input.receivedAt > businessDate()) throw new AppError(422, 'INVALID_RECEIVED_DATE', 'Return receipt date must be valid and cannot be in the future in the business timezone.');
    const { orderId, returnId } = await params; const digest = hashRequest(input); const scope = `return.receive:${user.id}:${orderId}:${returnId}`;
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) { if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: previous.responseJson as object, replay: true }; }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const found = await tx.order.findUnique({ where: { publicId: orderId } });
      if (!found) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      const locked = await tx.$queryRaw<Array<{ status: string; version: number; store_id: number }>>`SELECT internal_status AS status, version, store_id FROM orders WHERE id = ${found.id} FOR UPDATE`;
      const current = locked[0];
      if (!current) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      if (current.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This order changed. Reload before receiving the return.', undefined, { currentVersion: current.version });
      if (!user.isAdministrator) { const store = await tx.store.findUnique({ where: { id: current.store_id }, select: { publicId: true } }); if (!store || !user.assignedStores.some((assigned) => assigned.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot receive returns for this store.'); }
      const record = await tx.orderReturn.findFirst({ where: { publicId: returnId, orderId: found.id }, include: { lines: { include: { orderLine: true }, orderBy: { id: 'asc' } } } });
      if (!record) throw new AppError(404, 'RETURN_NOT_FOUND', 'Return record not found.');
      if (record.status !== 'PROCESSING') throw new AppError(409, 'RETURN_NOT_RECEIVABLE', 'This return is no longer awaiting receipt.');
      const quantities = new Map<number, number>();
      for (const line of record.lines) quantities.set(line.orderLine.variantId, (quantities.get(line.orderLine.variantId) ?? 0) + line.quantityExpected);
      for (const variantId of [...quantities.keys()].sort((a, b) => a - b)) {
        await tx.inventoryBalance.upsert({ where: { storeId_variantId: { storeId: current.store_id, variantId } }, update: {}, create: { storeId: current.store_id, variantId } });
        await tx.$queryRaw`SELECT id FROM inventory_balances WHERE store_id = ${current.store_id} AND variant_id = ${variantId} FOR UPDATE`;
      }
      const historyLines: Array<{ lineId: number; fromStatus: string | null }> = [];
      for (const line of record.lines) {
        await tx.returnLine.update({ where: { id: line.id }, data: { quantityReceived: line.quantityExpected, quantityPendingInspection: line.quantityExpected } });
        await tx.orderLine.update({ where: { id: line.orderLineId }, data: { lineStatus: 'RETURNED', inspectionStatus: 'PENDING' } });
        historyLines.push({ lineId: line.orderLineId, fromStatus: line.orderLine.lineStatus });
        await tx.inventoryMovement.create({ data: { storeId: current.store_id, variantId: line.orderLine.variantId, bucket: 'PENDING_INSPECTION', quantity: line.quantityExpected, type: 'RETURN_RECEIPT', referenceType: 'return', referenceId: record.publicId, actorId: user.id } });
      }
      for (const [variantId, quantity] of quantities) await tx.inventoryBalance.update({ where: { storeId_variantId: { storeId: current.store_id, variantId } }, data: { pendingInspection: { increment: quantity }, version: { increment: 1 } } });
      const updatedReturn = await tx.orderReturn.update({ where: { id: record.id }, data: { status: 'INSPECTION_PENDING', receivedAt, receivedBy: user.id } });
      const freshLines = await tx.orderLine.findMany({ where: { orderId: found.id }, select: { lineStatus: true, inspectionStatus: true } });
      const nextStatus = deriveOrderStatus(freshLines.map((line) => ({ status: line.lineStatus ?? current.status, inspectionStatus: line.inspectionStatus })));
      await tx.order.update({ where: { id: found.id }, data: { status: nextStatus, version: { increment: 1 } } });
      for (const line of historyLines) await tx.orderStatusHistory.create({ data: { orderId: found.id, orderLineId: line.lineId, fromStatus: line.fromStatus, toStatus: 'RETURNED', changeSource: 'USER', reason: `Return ${record.returnNumber} physically received`, actorUserId: user.id } });
      const warning = await tx.recordWarning.findFirst({ where: { recordType: 'order', recordId: BigInt(found.id), warningCode: 'pending_inspection', isActive: true } });
      if (!warning) await tx.recordWarning.create({ data: { recordType: 'order', recordId: BigInt(found.id), warningCode: 'pending_inspection', severity: 'WARNING', message: `Returned goods in ${record.returnNumber} are awaiting inspection.`, createdBy: user.id } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'return.received', module: 'returns', referenceType: 'return', referenceId: record.publicId, requestId, afterJson: { receivedAt: updatedReturn.receivedAt?.toISOString(), lineCount: record.lines.length, quantity: record.lines.reduce((sum, line) => sum + line.quantityExpected, 0), orderStatus: nextStatus } } });
      const response = { id: record.publicId, status: 'inspection_pending', orderStatus: nextStatus.toLowerCase(), receivedAt: input.receivedAt, version: input.version + 1 };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'RETURN_RECEIVE_CONFLICT', 'This return has already been received or changed. Reload before trying again.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
