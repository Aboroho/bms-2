import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { weightedAverageCost } from '@/backend/modules/inventory/domain/stock';
import { purchaseStatus, remainingQuantity, splitReceiptQuantity } from '@/backend/modules/purchasing/domain/purchase';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ purchaseId: string }> };
const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const schema = z.object({ version: z.number().int().positive(), receivingStoreId: z.string().min(1), receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), note: z.string().max(500).nullable().optional(), allowOverReceiving: z.boolean().default(false), overReceivingReason: z.string().trim().min(5).max(500).nullable().optional(), lines: z.array(z.object({ variantId: z.string().min(1), quantityReceived: z.number().int().min(0).max(100000), actualUnitCost: money.optional() }).strict()).min(1).max(500) }).strict();

function dateOnly(value: string) { const date = new Date(`${value}T00:00:00.000Z`); return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date; }

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  let retryScope: string | null = null; let retryKey: string | null = null; let retryHash: string | null = null;
  try {
    assertSameOrigin(request);
    const user = await requireUser('purchases.receive');
    if (!user.permissions.includes('costs.view')) throw new AppError(403, 'COST_PERMISSION_REQUIRED', 'The receiving workflow requires cost visibility so the actual unit cost can be verified.');
    const idempotencyKey = request.headers.get('idempotency-key');
    if (!idempotencyKey || idempotencyKey.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the receiving quantities and actual costs.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data;
    const receivedAt = dateOnly(input.receivedAt);
    if (!receivedAt || receivedAt.getTime() > Date.now()) throw new AppError(422, 'INVALID_RECEIVED_DATE', 'Receiving date must be valid and cannot be in the future.');
    if (!input.lines.some((line) => line.quantityReceived > 0)) throw new AppError(422, 'EMPTY_RECEIPT', 'Enter a positive quantity for at least one variant.');
    if (input.lines.some((line) => line.quantityReceived > 0 && !line.actualUnitCost)) throw new AppError(422, 'ACTUAL_COST_REQUIRED', 'Actual unit cost is required for each received quantity.');
    if (new Set(input.lines.map((line) => line.variantId)).size !== input.lines.length) throw new AppError(422, 'DUPLICATE_RECEIPT_LINE', 'Each variant can appear only once in a receipt batch.');
    if (input.allowOverReceiving && !user.permissions.includes('purchases.receive_over')) throw new AppError(403, 'FORBIDDEN', 'You cannot authorise over-receiving.');
    const digest = hashRequest(input); const { purchaseId } = await params;
    retryScope = `purchase.receive:${user.id}:${purchaseId}`; retryKey = idempotencyKey; retryHash = digest;
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope: retryScope!, key: idempotencyKey } } });
      if (previous && previous.expiresAt > new Date()) {
        if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.');
        return { data: previous.responseJson as object, replay: true };
      }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const purchase = await tx.purchase.findUnique({ where: { publicId: purchaseId } });
      if (!purchase) throw new AppError(404, 'PURCHASE_NOT_FOUND', 'Purchase not found.');
      const lockedPurchase = await tx.$queryRaw<Array<{ id: number; version: number; status: string }>>`SELECT id, version, status FROM purchases WHERE id = ${purchase.id} FOR UPDATE`;
      const current = lockedPurchase[0];
      if (!current) throw new AppError(404, 'PURCHASE_NOT_FOUND', 'Purchase not found.');
      if (current.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This purchase changed. Reload it before receiving stock.', undefined, { currentVersion: current.version });
      if (current.status === 'CANCELLED' || current.status === 'RECEIVED') throw new AppError(409, 'PURCHASE_NOT_RECEIVABLE', 'This purchase cannot receive more stock.');
      const lockedLines = await tx.$queryRaw<Array<{ id: number; variant_id: number; ordered_quantity: number; received_quantity: number }>>`SELECT id, variant_id, ordered_quantity, received_quantity FROM purchase_lines WHERE purchase_id = ${purchase.id} ORDER BY variant_id FOR UPDATE`;
      const lineMap = new Map(lockedLines.map((line) => [line.variant_id, line]));
      const store = await tx.store.findUnique({ where: { publicId: input.receivingStoreId } });
      if (!store || store.status !== 'ACTIVE') throw new AppError(404, 'STORE_NOT_FOUND', 'Active receiving store not found.');
      if (!user.isAdministrator && !user.assignedStores.some((assigned) => assigned.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You are not assigned to the receiving store.');
      const variants = await tx.productVariant.findMany({ where: { publicId: { in: input.lines.map((line) => line.variantId) } }, include: { product: true } });
      const variantMap = new Map(variants.map((variant) => [variant.publicId, variant]));
      const receiving = input.lines.filter((line) => line.quantityReceived > 0).map((line) => {
        const variant = variantMap.get(line.variantId);
        if (!variant) throw new AppError(404, 'VARIANT_NOT_FOUND', 'One or more variants were not found.');
        const purchaseLine = lineMap.get(variant.id);
        if (!purchaseLine) throw new AppError(422, 'VARIANT_NOT_IN_PURCHASE', `${variant.sku} is not part of this purchase.`);
        const remaining = remainingQuantity(purchaseLine.ordered_quantity, purchaseLine.received_quantity);
        const mayOverReceive = input.allowOverReceiving && Boolean(input.overReceivingReason) && user.permissions.includes('purchases.receive_over');
        const receiptSplit = splitReceiptQuantity(line.quantityReceived, remaining, mayOverReceive);
        return { variant, purchaseLine, quantity: receiptSplit.received, over: receiptSplit.overReceived, actualUnitCost: line.actualUnitCost! };
      });
      if (receiving.some((line) => line.over > 0) && !user.permissions.includes('purchases.receive_over')) throw new AppError(403, 'FORBIDDEN', 'You cannot authorise over-receiving.');
      const ordered = [...receiving].sort((a, b) => a.variant.id - b.variant.id);
      const costSnapshots = new Map<number, { before: string; after: string; purchaseBefore: string | null; existingQuantity: number }>();
      for (const item of ordered) {
        const lockedVariants = await tx.$queryRaw<Array<{ average_cost: string; purchase_cost: string | null }>>`SELECT average_cost, purchase_cost FROM product_variants WHERE id = ${item.variant.id} FOR UPDATE`;
        if (!lockedVariants[0]) throw new AppError(404, 'VARIANT_NOT_FOUND', 'Variant not found.');
        const balances = await tx.$queryRaw<Array<{ on_hand: number; pending_inspection: number }>>`SELECT on_hand, pending_inspection FROM inventory_balances WHERE variant_id = ${item.variant.id} ORDER BY store_id FOR UPDATE`;
        const onHandAndInspection = balances.reduce((sum, row) => sum + row.on_hand + row.pending_inspection, 0);
        const inTransitAggregate = await tx.transferLine.aggregate({ where: { variantId: item.variant.id, transfer: { status: 'IN_TRANSIT' } }, _sum: { quantity: true } });
        const inTransit = inTransitAggregate._sum.quantity ?? 0;
        const existingQuantity = Math.max(0, onHandAndInspection + inTransit);
        const before = lockedVariants[0].average_cost.toString();
        const after = weightedAverageCost(existingQuantity, before, item.quantity, item.actualUnitCost);
        costSnapshots.set(item.variant.id, { before, after, purchaseBefore: lockedVariants[0].purchase_cost, existingQuantity });
        await tx.inventoryBalance.upsert({ where: { storeId_variantId: { storeId: store.id, variantId: item.variant.id } }, update: {}, create: { storeId: store.id, variantId: item.variant.id } });
        await tx.$queryRaw`SELECT id FROM inventory_balances WHERE store_id = ${store.id} AND variant_id = ${item.variant.id} FOR UPDATE`;
      }
      const batchNumber = await tx.receivingBatch.count({ where: { purchaseId: purchase.id } }) + 1;
      const batch = await tx.receivingBatch.create({ data: { purchaseId: purchase.id, batchNumber, storeId: store.id, receivedAt, note: input.note ?? null } });
      const responseLines: Array<{ variantId: string; sku: string; quantityReceived: number; quantityOverReceived: number; actualUnitCost: string; averageCostBefore: string; averageCostAfter: string; onHand: number }> = [];
      for (const item of ordered) {
        const snapshot = costSnapshots.get(item.variant.id)!;
        const lineCost = new Decimal(item.actualUnitCost).mul(item.quantity).toFixed(2);
        const updatedBalance = await tx.inventoryBalance.update({ where: { storeId_variantId: { storeId: store.id, variantId: item.variant.id } }, data: { onHand: { increment: item.quantity }, version: { increment: 1 } } });
        await tx.productVariant.update({ where: { id: item.variant.id }, data: { averageCost: snapshot.after, purchaseCost: item.actualUnitCost } });
        await tx.purchaseLine.update({ where: { id: item.purchaseLine.id }, data: { receivedQuantity: { increment: item.quantity }, overReceivedQuantity: { increment: item.over } } });
        await tx.receivingBatchLine.create({ data: { batchId: batch.id, purchaseLineId: item.purchaseLine.id, variantId: item.variant.id, storeId: store.id, quantity: item.quantity, quantityOverReceived: item.over, actualUnitCost: item.actualUnitCost, lineCostTotal: lineCost, averageCostBefore: snapshot.before, averageCostAfter: snapshot.after, purchaseCostBefore: snapshot.purchaseBefore, purchaseCostAfter: item.actualUnitCost } });
        await tx.inventoryMovement.create({ data: { storeId: store.id, variantId: item.variant.id, bucket: 'ON_HAND', quantity: item.quantity, type: 'PURCHASE_RECEIPT', referenceType: 'purchase_receipt', referenceId: batch.publicId, actorId: user.id } });
        responseLines.push({ variantId: item.variant.publicId, sku: item.variant.sku, quantityReceived: item.quantity, quantityOverReceived: item.over, actualUnitCost: item.actualUnitCost, averageCostBefore: snapshot.before, averageCostAfter: snapshot.after, onHand: updatedBalance.onHand });
      }
      const freshLines = await tx.$queryRaw<Array<{ ordered_quantity: number; received_quantity: number }>>`SELECT ordered_quantity, received_quantity FROM purchase_lines WHERE purchase_id = ${purchase.id} ORDER BY variant_id FOR UPDATE`;
      const nextStatus = purchaseStatus(freshLines.map((line) => ({ ordered: line.ordered_quantity, received: line.received_quantity })));
      await tx.purchase.update({ where: { id: purchase.id }, data: { status: nextStatus, version: { increment: 1 } } });
      const response = { receipt: { id: batch.publicId, purchaseId, batchNumber, receivingStoreId: store.publicId, receivedAt: input.receivedAt, lines: user.permissions.includes('costs.view') ? responseLines : responseLines.map(({ variantId, sku, quantityReceived, quantityOverReceived, onHand }) => ({ variantId, sku, quantityReceived, quantityOverReceived, onHand })) }, purchaseStatus: nextStatus.toLowerCase() };
      await tx.activityLog.create({ data: { actorId: user.id, action: 'purchase.received', module: 'purchasing', referenceType: 'purchase', referenceId: purchaseId, reason: input.overReceivingReason ?? undefined, requestId, afterJson: { batchId: batch.publicId, batchNumber, receivedLineCount: ordered.length, purchaseStatus: nextStatus } } });
      await tx.idempotencyRecord.create({ data: { scope: retryScope!, key: idempotencyKey, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId, result.replay ? 200 : 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002' && retryScope && retryKey && retryHash) {
      const previous = await db.idempotencyRecord.findUnique({ where: { scope_key: { scope: retryScope, key: retryKey } } });
      if (previous?.requestHash === retryHash && previous.responseJson) return success(previous.responseJson as object, requestId);
      return toErrorResponse(new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This idempotency key was already used.'), requestId);
    }
    return toErrorResponse(error, requestId);
  }
}
