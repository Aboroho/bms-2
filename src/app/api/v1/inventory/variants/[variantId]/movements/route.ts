import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ variantId: string }> };
const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().refine((value) => [10, 25, 50, 100].includes(value)).default(25),
  storeId: z.string().optional(), bucket: z.enum(['on_hand', 'reserved', 'pending_inspection', 'damaged', 'in_transit']).optional(),
  type: z.enum(['purchase_receipt', 'order_dispatch', 'in_store_sale', 'return_receipt', 'exchange_receipt', 'inspection_restock', 'inspection_damaged', 'adjustment', 'damaged_write_off', 'transfer_out', 'transfer_in', 'reservation', 'reservation_release', 'override_reversal']).optional(),
  from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional(), userId: z.string().optional(),
  includeReservationEvents: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
}).refine((value) => !value.from || !value.to || new Date(value.from) <= new Date(value.to), { message: 'from must be before to' });

export async function GET(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('inventory.view');
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) throw new AppError(400, 'INVALID_QUERY', 'One or more movement filters are invalid.');
    const input = parsed.data; const { variantId } = await params;
    const variant = await db.productVariant.findUnique({ where: { publicId: variantId }, include: { product: true, balances: { include: { store: true } } } });
    if (!variant) throw new AppError(404, 'VARIANT_NOT_FOUND', 'Variant not found.');
    const store = input.storeId ? await db.store.findUnique({ where: { publicId: input.storeId } }) : null;
    if (input.storeId && !store) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found.');
    let actorId: number | undefined;
    if (input.userId) { const actor = await db.user.findUnique({ where: { publicId: input.userId }, select: { id: true } }); if (!actor) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.'); actorId = actor.id; }
    const filter: Record<string, unknown> = {
      variantId: variant.id,
      ...(store ? { storeId: store.id } : {}), ...(input.bucket ? { bucket: input.bucket.toUpperCase() } : {}),
      ...(input.type ? { type: input.type.toUpperCase() } : {}), ...(actorId ? { actorId } : {}),
      ...(input.from || input.to ? { createdAt: { ...(input.from ? { gte: new Date(input.from) } : {}), ...(input.to ? { lte: new Date(input.to) } : {}) } } : {}),
      ...(!input.includeReservationEvents ? { type: { notIn: ['RESERVATION', 'RESERVATION_RELEASE'] } } : {}),
    };
    if (input.type) filter.type = input.type.toUpperCase();
    const [items, totalItems] = await Promise.all([
      db.inventoryMovement.findMany({ where: filter, include: { store: { select: { publicId: true, name: true } }, actor: { select: { publicId: true, name: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (input.page - 1) * input.perPage, take: input.perPage }),
      db.inventoryMovement.count({ where: filter }),
    ]);
    const orderIds = items.filter((row) => row.referenceType === 'order').map((row) => row.referenceId).filter((id): id is string => !!id);
    const transferIds = items.filter((row) => row.referenceType === 'transfer').map((row) => row.referenceId).filter((id): id is string => !!id);
    const batchIds = items.filter((row) => row.referenceType === 'purchase_receipt').map((row) => row.referenceId).filter((id): id is string => !!id);
    const returnIds = items.filter((row) => row.referenceType === 'return').map((row) => row.referenceId).filter((id): id is string => !!id);
    const exchangeReceiptIds = items.filter((row) => row.referenceType === 'exchange_goods_receipt').map((row) => row.referenceId).filter((id): id is string => !!id);
    const [referenceOrders, referenceTransfers, referenceBatches, referenceReturns, referenceExchangeReceipts] = await Promise.all([
      db.order.findMany({ where: { publicId: { in: orderIds } }, select: { publicId: true, number: true } }),
      db.transfer.findMany({ where: { publicId: { in: transferIds } }, select: { publicId: true, number: true } }),
      db.receivingBatch.findMany({ where: { publicId: { in: batchIds } }, include: { purchase: { select: { number: true } } } }),
      db.orderReturn.findMany({ where: { publicId: { in: returnIds } }, select: { publicId: true, returnNumber: true } }),
      db.exchangeGoodsReceipt.findMany({ where: { publicId: { in: exchangeReceiptIds } }, include: { return: { select: { returnNumber: true } } } }),
    ]);
    const orderNumbers = new Map(referenceOrders.map((row) => [row.publicId, row.number]));
    const transferNumbers = new Map(referenceTransfers.map((row) => [row.publicId, row.number]));
    const batchNumbers = new Map(referenceBatches.map((row) => [row.publicId, `${row.purchase.number} / Batch ${row.batchNumber}`]));
    const returnNumbers = new Map(referenceReturns.map((row) => [row.publicId, row.returnNumber]));
    const exchangeReceiptNumbers = new Map(referenceExchangeReceipts.map((row) => [row.publicId, row.return.returnNumber]));
    const movementData = await Promise.all(items.map(async (item) => {
      const later = await db.inventoryMovement.aggregate({ where: { variantId: variant.id, storeId: item.storeId, bucket: item.bucket, OR: [{ createdAt: { gt: item.createdAt } }, { createdAt: item.createdAt, id: { gt: item.id } }] }, _sum: { quantity: true } });
      let current = 0;
      if (item.bucket === 'IN_TRANSIT') {
        const total = await db.inventoryMovement.aggregate({ where: { variantId: variant.id, storeId: item.storeId, bucket: 'IN_TRANSIT' }, _sum: { quantity: true } }); current = total._sum.quantity ?? 0;
      } else {
        const balance = variant.balances.find((row) => row.storeId === item.storeId);
        current = item.bucket === 'ON_HAND' ? balance?.onHand ?? 0 : item.bucket === 'RESERVED' ? balance?.reserved ?? 0 : item.bucket === 'PENDING_INSPECTION' ? balance?.pendingInspection ?? 0 : balance?.damaged ?? 0;
      }
      const type = item.type.toLowerCase(); const referenceNumber = item.referenceType === 'order' ? orderNumbers.get(item.referenceId ?? '') : item.referenceType === 'transfer' ? transferNumbers.get(item.referenceId ?? '') : item.referenceType === 'purchase_receipt' ? batchNumbers.get(item.referenceId ?? '') : item.referenceType === 'return' ? returnNumbers.get(item.referenceId ?? '') : item.referenceType === 'exchange_goods_receipt' ? exchangeReceiptNumbers.get(item.referenceId ?? '') : item.referenceType === 'inventory_adjustment' ? `ADJ-${String(item.id).padStart(6, '0')}` : undefined;
      return { id: item.publicId, variantId, storeId: item.store.publicId, storeName: item.store.name, bucket: item.bucket.toLowerCase(), movementType: type, quantityChange: item.quantity, balanceAfter: current - (later._sum.quantity ?? 0), reference: item.referenceType && item.referenceId ? { type: item.referenceType, id: item.referenceId, ...(referenceNumber ? { number: referenceNumber } : {}) } : null, reason: item.reason, actor: item.actor ? { id: item.actor.publicId, name: item.actor.name } : { id: null, name: 'System' }, createdAt: item.createdAt.toISOString() };
    }));
    const balances = variant.balances.map((balance) => ({ storeId: balance.store.publicId, storeName: balance.store.name, onHand: balance.onHand, reserved: balance.reserved, available: balance.onHand - balance.reserved, pendingInspection: balance.pendingInspection, damaged: balance.damaged }));
    const transit = await db.inventoryMovement.aggregate({ where: { variantId: variant.id, bucket: 'IN_TRANSIT' }, _sum: { quantity: true } });
    return success({ variant: { id: variant.publicId, sku: variant.sku, title: variant.title, product: { id: variant.product.publicId, title: variant.product.title }, ...(user.permissions.includes('costs.view') ? { purchaseCost: (variant.purchaseCost ?? variant.product.purchaseCost).toFixed(2), averageCost: variant.averageCost.toFixed(2) } : {}) }, balances, inTransit: transit._sum.quantity ?? 0, items: movementData, meta: { page: input.page, perPage: input.perPage, totalItems, totalPages: Math.ceil(totalItems / input.perPage), requestId } }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
