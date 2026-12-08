import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { calculateRefundLimit } from '@/backend/modules/orders/domain/refunds';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ orderId: string; refundId: string }> };
const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const patchSchema = z.object({ version: z.number().int().positive(), changeReason: z.string().trim().min(5).max(500), amount: money, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), method: z.string().trim().min(1).max(40), reason: z.string().trim().min(1).max(60), note: z.string().trim().max(500).nullable().optional(), orderLineId: z.string().min(1).nullable().optional(), overrideLimit: z.boolean().default(false), overrideReason: z.string().trim().max(500).nullable().optional() }).strict();
const deleteSchema = z.object({ version: z.number().int().positive(), reason: z.string().trim().min(5).max(500) }).strict();
function dateOnly(value: string) { const date = new Date(`${value}T00:00:00.000Z`); return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date; }
function businessDate() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }

export async function PATCH(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('refunds.manage'); const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the refund update fields.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data; const refundDate = dateOnly(input.date); const amount = new Decimal(input.amount);
    if (!refundDate || input.date > businessDate()) throw new AppError(422, 'INVALID_REFUND_DATE', 'Refund date must be valid and cannot be in the future in the business timezone.');
    if (!amount.isFinite() || amount.lte(0)) throw new AppError(422, 'INVALID_REFUND_AMOUNT', 'Refund amount must be greater than zero.');
    if (input.reason === 'other' && !input.note?.trim()) throw new AppError(422, 'REFUND_NOTE_REQUIRED', 'Add a note when the refund reason is Other.');
    if (input.overrideLimit && !user.permissions.includes('refunds.override')) throw new AppError(403, 'REFUND_OVERRIDE_FORBIDDEN', 'You cannot override the refund limit.');
    if (input.overrideLimit && !input.overrideReason?.trim()) throw new AppError(422, 'OVERRIDE_REASON_REQUIRED', 'An override reason is required.');
    const { orderId, refundId } = await params; const scope = `refund.update:${user.id}:${refundId}`; const digest = hashRequest(input);
    const result = await db.$transaction(async (tx) => {
      const prior = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (prior && prior.expiresAt > new Date()) { if (prior.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: prior.responseJson as object, replay: true }; }
      if (prior) await tx.idempotencyRecord.delete({ where: { id: prior.id } });
      const order = await tx.order.findUnique({ where: { publicId: orderId }, include: { store: { select: { publicId: true } } } });
      if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      if (!user.isAdministrator && !user.assignedStores.some((store) => store.id === order.store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot manage refunds for this order.');
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id} FOR UPDATE`;
      const refund = await tx.refund.findFirst({ where: { publicId: refundId, orderId: order.id } });
      if (!refund) throw new AppError(404, 'REFUND_NOT_FOUND', 'Refund not found.');
      if (refund.status !== 'RECORDED') throw new AppError(409, 'REFUND_NOT_EDITABLE', 'Voided refunds cannot be edited.');
      if (refund.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This refund changed. Reload before editing.', undefined, { currentVersion: refund.version });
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
      const otherRefunds = await tx.refund.findMany({ where: { orderId: order.id, status: 'RECORDED', id: { not: refund.id } }, select: { amount: true } });
      const totals = calculateRefundLimit({ channel: order.channel, amountPaid: order.amountPaid?.toFixed(2) ?? null, courierCollectedAmount: order.courierCollectedAmount?.toFixed(2) ?? null, customerCollectableAmount: order.customerCollectableAmount.toFixed(2) }, otherRefunds.map((item) => item.amount.toFixed(2)));
      if (new Decimal(totals.totalRefunded).plus(amount).greaterThan(totals.limit) && !input.overrideLimit) throw new AppError(409, 'REFUND_LIMIT_EXCEEDED', `Refund exceeds the collected amount. Remaining refundable amount is ৳${totals.remaining}.`, undefined, { limit: totals.limit, totalRefunded: totals.totalRefunded, remaining: totals.remaining });
      const updated = await tx.refund.update({ where: { id: refund.id }, data: { amount: amount.toFixed(2), refundDate, method: method.code, reasonCode: reason.code, note: input.note ?? null, linkedOrderLineId, overrideLimit: input.overrideLimit, overrideReason: input.overrideLimit ? input.overrideReason : null, updatedBy: user.id, version: { increment: 1 } } });
      const after = calculateRefundLimit({ channel: order.channel, amountPaid: order.amountPaid?.toFixed(2) ?? null, courierCollectedAmount: order.courierCollectedAmount?.toFixed(2) ?? null, customerCollectableAmount: order.customerCollectableAmount.toFixed(2) }, [...otherRefunds.map((item) => item.amount.toFixed(2)), updated.amount.toFixed(2)]);
      await tx.activityLog.create({ data: { actorId: user.id, action: 'refund.updated', module: 'refunds', referenceType: 'order', referenceId: order.publicId, reason: input.changeReason, requestId, beforeJson: { refundId, amount: refund.amount.toFixed(2), status: refund.status }, afterJson: { refundId, amount: updated.amount.toFixed(2), method: updated.method, reason: updated.reasonCode, totalRefunded: after.totalRefunded, remaining: after.remaining } } });
      const response = { id: updated.publicId, amount: updated.amount.toFixed(2), date: input.date, method: updated.method, reason: updated.reasonCode, totalRefunded: after.totalRefunded, refundableRemaining: after.remaining, version: updated.version };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'REFUND_UPDATE_CONFLICT', 'This refund conflicts with another change. Reload and try again.'), requestId);
    return toErrorResponse(error, requestId);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('refunds.manage'); const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = deleteSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'A refund version and void reason are required.');
    const input = parsed.data; const { orderId, refundId } = await params; const scope = `refund.void:${user.id}:${refundId}`; const digest = hashRequest(input);
    const result = await db.$transaction(async (tx) => {
      const prior = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (prior && prior.expiresAt > new Date()) { if (prior.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: prior.responseJson as object, replay: true }; }
      if (prior) await tx.idempotencyRecord.delete({ where: { id: prior.id } });
      const order = await tx.order.findUnique({ where: { publicId: orderId }, include: { store: { select: { publicId: true } } } });
      if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      if (!user.isAdministrator && !user.assignedStores.some((store) => store.id === order.store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot manage refunds for this order.');
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id} FOR UPDATE`;
      const refund = await tx.refund.findFirst({ where: { publicId: refundId, orderId: order.id } });
      if (!refund) throw new AppError(404, 'REFUND_NOT_FOUND', 'Refund not found.');
      if (refund.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This refund changed. Reload before voiding.', undefined, { currentVersion: refund.version });
      if (refund.status !== 'RECORDED') throw new AppError(409, 'REFUND_NOT_EDITABLE', 'This refund has already been voided.');
      const updated = await tx.refund.update({ where: { id: refund.id }, data: { status: 'VOIDED', updatedBy: user.id, version: { increment: 1 } } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'refund.voided', module: 'refunds', referenceType: 'order', referenceId: order.publicId, reason: input.reason, requestId, beforeJson: { refundId, amount: refund.amount.toFixed(2), status: refund.status }, afterJson: { refundId, amount: updated.amount.toFixed(2), status: updated.status } } });
      const response = { id: updated.publicId, status: 'voided', version: updated.version };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'REFUND_VOID_CONFLICT', 'This refund conflicts with another change. Reload and try again.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
