import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { calculateRefundLimit } from '@/backend/modules/orders/domain/refunds';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const createSchema = z.object({ amount: money, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), method: z.string().trim().min(1).max(40), reason: z.string().trim().min(1).max(60), note: z.string().trim().max(500).nullable().optional(), orderLineId: z.string().min(1).nullable().optional(), overrideLimit: z.boolean().default(false), overrideReason: z.string().trim().max(500).nullable().optional() }).strict();
function dateOnly(value: string) { const date = new Date(`${value}T00:00:00.000Z`); return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date; }
function businessDate() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
async function getOrderAccess(user: Awaited<ReturnType<typeof requireUser>>, tx: Pick<typeof db, 'order'>, publicId: string) {
  const order = await tx.order.findUnique({ where: { publicId }, include: { store: { select: { publicId: true } } } });
  if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
  if (!user.isAdministrator && !user.assignedStores.some((store) => store.id === order.store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot manage refunds for this order.');
  return order;
}

export async function GET(_request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('orders.view'); const { orderId } = await params;
    const order = await getOrderAccess(user, db, orderId);
    const [refunds, methods, reasons] = await Promise.all([
      db.refund.findMany({ where: { orderId: order.id }, include: { creator: { select: { name: true } }, updater: { select: { name: true } }, linkedOrderLine: { select: { publicId: true, variantSkuSnapshot: true, productTitleSnapshot: true } } }, orderBy: [{ refundDate: 'desc' }, { id: 'desc' }] }),
      db.settingOption.findMany({ where: { settingGroup: 'refund_methods', isActive: true }, orderBy: { sortOrder: 'asc' }, select: { code: true, label: true } }),
      db.settingOption.findMany({ where: { settingGroup: 'refund_reasons', isActive: true }, orderBy: { sortOrder: 'asc' }, select: { code: true, label: true } }),
    ]);
    const limit = calculateRefundLimit({ channel: order.channel, amountPaid: order.amountPaid?.toFixed(2) ?? null, courierCollectedAmount: order.courierCollectedAmount?.toFixed(2) ?? null, customerCollectableAmount: order.customerCollectableAmount.toFixed(2) }, refunds.filter((refund) => refund.status === 'RECORDED').map((refund) => refund.amount.toFixed(2)));
    return success({ limit, methods, reasons, refunds: refunds.map((refund) => ({ id: refund.publicId, refundNumber: refund.refundNumber, amount: refund.amount.toFixed(2), date: refund.refundDate.toISOString().slice(0, 10), method: refund.method, reason: refund.reasonCode, note: refund.note, orderLine: refund.linkedOrderLine ? { id: refund.linkedOrderLine.publicId, sku: refund.linkedOrderLine.variantSkuSnapshot, productTitle: refund.linkedOrderLine.productTitleSnapshot } : null, status: refund.status.toLowerCase(), overrideLimit: refund.overrideLimit, overrideReason: refund.overrideReason, version: refund.version, createdBy: refund.creator.name, updatedBy: refund.updater?.name ?? null })) }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('refunds.record');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the refund amount, date, method and reason.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data; const refundDate = dateOnly(input.date);
    if (!refundDate || input.date > businessDate()) throw new AppError(422, 'INVALID_REFUND_DATE', 'Refund date must be valid and cannot be in the future in the business timezone.');
    const amount = new Decimal(input.amount);
    if (!amount.isFinite() || amount.lte(0)) throw new AppError(422, 'INVALID_REFUND_AMOUNT', 'Refund amount must be greater than zero.');
    if (input.reason === 'other' && !input.note?.trim()) throw new AppError(422, 'REFUND_NOTE_REQUIRED', 'Add a note when the refund reason is Other.');
    if (input.overrideLimit && !user.permissions.includes('refunds.override')) throw new AppError(403, 'REFUND_OVERRIDE_FORBIDDEN', 'You cannot override the refund limit.');
    if (input.overrideLimit && !input.overrideReason?.trim()) throw new AppError(422, 'OVERRIDE_REASON_REQUIRED', 'An override reason is required.');
    const { orderId } = await params; const digest = hashRequest(input); const scope = `refund.create:${user.id}:${orderId}`;
    const result = await db.$transaction(async (tx) => {
      const prior = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (prior && prior.expiresAt > new Date()) { if (prior.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: prior.responseJson as object, replay: true }; }
      if (prior) await tx.idempotencyRecord.delete({ where: { id: prior.id } });
      const order = await getOrderAccess(user, tx, orderId);
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id} FOR UPDATE`;
      const method = await tx.settingOption.findFirst({ where: { settingGroup: 'refund_methods', code: input.method, isActive: true } });
      const reason = await tx.settingOption.findFirst({ where: { settingGroup: 'refund_reasons', code: input.reason, isActive: true } });
      if (!method) throw new AppError(422, 'INVALID_REFUND_METHOD', 'Select an active refund method.');
      if (!reason) throw new AppError(422, 'INVALID_REFUND_REASON', 'Select an active refund reason.');
      let linkedOrderLineId: number | null = null;
      if (input.orderLineId) {
        const line = await tx.orderLine.findFirst({ where: { publicId: input.orderLineId, orderId: order.id } });
        if (!line || !['DELIVERED', 'RETURNED', 'DAMAGED', 'EXCHANGED'].includes(line.lineStatus?.toUpperCase() ?? '')) throw new AppError(422, 'INVALID_REFUND_LINE', 'Choose a delivered or completed order line.');
        linkedOrderLineId = line.id;
      }
      const active = await tx.refund.findMany({ where: { orderId: order.id, status: 'RECORDED' }, select: { amount: true } });
      const amounts = calculateRefundLimit({ channel: order.channel, amountPaid: order.amountPaid?.toFixed(2) ?? null, courierCollectedAmount: order.courierCollectedAmount?.toFixed(2) ?? null, customerCollectableAmount: order.customerCollectableAmount.toFixed(2) }, active.map((refund) => refund.amount.toFixed(2)));
      if (new Decimal(amounts.totalRefunded).plus(amount).greaterThan(amounts.limit) && !input.overrideLimit) throw new AppError(409, 'REFUND_LIMIT_EXCEEDED', `Refund exceeds the collected amount. Remaining refundable amount is ৳${amounts.remaining}.`, undefined, { limit: amounts.limit, totalRefunded: amounts.totalRefunded, remaining: amounts.remaining });
      const sequence = await tx.systemSequence.upsert({ where: { key: 'refund' }, create: { key: 'refund', value: 1 }, update: { value: { increment: 1 } } });
      const refundNumber = `REF-${String(sequence.value).padStart(6, '0')}`;
      const refund = await tx.refund.create({ data: { refundNumber, orderId: order.id, amount: amount.toFixed(2), refundDate, method: method.code, reasonCode: reason.code, note: input.note ?? null, linkedOrderLineId, overrideLimit: input.overrideLimit, overrideReason: input.overrideLimit ? input.overrideReason : null, createdBy: user.id } });
      const updated = calculateRefundLimit({ channel: order.channel, amountPaid: order.amountPaid?.toFixed(2) ?? null, courierCollectedAmount: order.courierCollectedAmount?.toFixed(2) ?? null, customerCollectableAmount: order.customerCollectableAmount.toFixed(2) }, [...active.map((item) => item.amount.toFixed(2)), amount.toFixed(2)]);
      await tx.activityLog.create({ data: { actorId: user.id, action: 'refund.recorded', module: 'refunds', referenceType: 'order', referenceId: order.publicId, reason: input.note ?? reason.label, requestId, afterJson: { refundId: refund.publicId, refundNumber, amount: refund.amount.toFixed(2), method: method.code, reason: reason.code, totalRefunded: updated.totalRefunded, remaining: updated.remaining, override: input.overrideLimit } } });
      const response = { id: refund.publicId, refundNumber, orderId: order.publicId, amount: refund.amount.toFixed(2), date: input.date, method: refund.method, reason: refund.reasonCode, orderLineId: input.orderLineId ?? null, totalRefunded: updated.totalRefunded, refundableRemaining: updated.remaining, version: refund.version };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId, result.replay ? 200 : 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'REFUND_CONFLICT', 'This refund conflicts with another change. Reload and try again.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
