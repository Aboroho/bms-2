import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { calculateOrderTotals } from '@/backend/modules/orders/domain/financials';
import { deriveOrderStatus } from '@/backend/modules/orders/domain/lifecycle';
import { normalisePhone } from '@/backend/modules/customers/domain/phone';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const listQuerySchema = z.object({ page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().refine((n) => [10, 25, 50, 100].includes(n)).default(25), search: z.string().trim().max(100).optional(), status: z.enum(['PENDING', 'PRE_ORDER', 'ON_HOLD', 'CONFIRMED', 'READY_TO_DISPATCH', 'DISPATCHED', 'DELIVERED', 'PARTIALLY_DELIVERED', 'RETURN_PROCESSING', 'RETURNED', 'DAMAGED', 'CANCELLED', 'EXCHANGE_PROCESSING', 'PARTIALLY_EXCHANGED', 'EXCHANGED']).optional(), storeId: z.string().optional() });
const discountSchema = z.object({ type: z.enum(['fixed', 'percentage']), value: money }).nullable().optional();
const customerSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('existing'), customerId: z.string().min(1), addressId: z.string().min(1) }).strict(),
  z.object({ mode: z.literal('new'), name: z.string().trim().min(2).max(160), primaryPhone: z.string().trim().min(1).max(30), alternativePhone: z.string().trim().max(30).nullable().optional(), address: z.object({ address: z.string().trim().min(3).max(5000), district: z.string().trim().min(2).max(100), additionalInformation: z.string().trim().max(2000).nullable().optional() }).strict() }).strict(),
]);
const createSchema = z.object({
  channel: z.enum(['in_store', 'facebook', 'instagram', 'website', 'phone', 'marketplace', 'other']),
  orderDate: z.string().datetime({ offset: true }),
  storeId: z.string().min(1),
  internalNote: z.string().max(5000).nullable().optional(),
  courierNote: z.string().max(5000).nullable().optional(),
  customer: customerSchema.optional(),
  lines: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1).max(100000), unitPrice: money.optional(), lineDiscount: discountSchema }).strict()).min(1).max(200),
  orderDiscount: discountSchema,
  deliveryCharge: money.optional(),
  exchange: z.object({ originalOrderId: z.string().min(1), selectionId: z.string().min(1) }).strict().optional(),
}).strict();

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('orders.view');
    const parsed = listQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) throw new AppError(400, 'INVALID_QUERY', 'One or more order filters are invalid.');
    const { page, perPage, search, status, storeId } = parsed.data;
    const selectedStore = storeId ? await db.store.findUnique({ where: { publicId: storeId } }) : null;
    if (storeId && !selectedStore) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found.');
    if (selectedStore && !user.isAdministrator && !user.assignedStores.some((store) => store.id === selectedStore.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot view this store.');
    const assignedStores = !user.isAdministrator && !selectedStore ? await db.store.findMany({ where: { publicId: { in: user.assignedStores.map((store) => store.id) } }, select: { id: true } }) : [];
    const where = { ...(status ? { status } : {}), ...(selectedStore ? { storeId: selectedStore.id } : !user.isAdministrator ? { storeId: { in: assignedStores.map((store) => store.id) } } : {}), ...(search ? { OR: [{ number: { contains: search } }, { customerNameSnapshot: { contains: search } }, { customerPhoneSnapshot: { contains: search } }, { courierConsignmentId: { contains: search } }, { courierTrackingCode: { contains: search } }] } : {}) };
    const [orders, totalItems] = await db.$transaction([db.order.findMany({ where, include: { store: true, lines: true }, orderBy: { orderDate: 'desc' }, skip: (page - 1) * perPage, take: perPage }), db.order.count({ where })]);
    const data = orders.map((order) => ({ id: order.publicId, orderNumber: order.number, channel: order.channel.toLowerCase(), internalStatus: order.status.toLowerCase(), courierStatus: order.courierStatus, settlementStatus: order.settlementStatus.toLowerCase(), store: { id: order.store.publicId, name: order.store.name }, customer: { name: order.customerNameSnapshot, phone: order.customerPhoneSnapshot }, lineCount: order.lines.length, customerCollectableAmount: order.customerCollectableAmount.toFixed(2), orderDate: order.orderDate.toISOString(), version: order.version }));
    return Response.json({ data, meta: { page, perPage, totalItems, totalPages: Math.ceil(totalItems / perPage), requestId } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('orders.create');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the order details.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data;
    if (input.exchange && !user.permissions.includes('exchanges.manage')) throw new AppError(403, 'FORBIDDEN', 'Exchange permission is required to create an exchange order.');
    if (new Set(input.lines.map((line) => line.variantId)).size !== input.lines.length) throw new AppError(422, 'DUPLICATE_ORDER_LINE', 'Choose each variant once and adjust its quantity.');
    const isInStore = input.channel === 'in_store';
    if (isInStore && input.deliveryCharge && new Decimal(input.deliveryCharge).greaterThan(0)) throw new AppError(422, 'DELIVERY_NOT_ALLOWED', 'In-store orders cannot have a delivery charge.');
    if (!isInStore && !input.customer) throw new AppError(422, 'CUSTOMER_REQUIRED', 'Online orders require a customer and delivery address.');
    const digest = hashRequest(input); const orderDate = new Date(input.orderDate);
    const result = await db.$transaction(async (tx) => {
      const scope = `order.create:${user.id}`;
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) {
        if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.');
        return { data: previous.responseJson as object, replay: true };
      }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const store = await tx.store.findUnique({ where: { publicId: input.storeId } });
      if (!store || store.status !== 'ACTIVE') throw new AppError(404, 'STORE_NOT_FOUND', 'Active store not found.');
      if (!user.isAdministrator && !user.assignedStores.some((assigned) => assigned.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You are not assigned to this store.');
      let exchangeOriginal: { id: number; publicId: string; number: string } | null = null;
      let exchangeLines: Array<{ id: number; publicId: string; quantity: number }> = [];
      if (input.exchange) {
        const selection = await tx.exchangeSelection.findUnique({ where: { publicId: input.exchange.selectionId }, include: { lines: { include: { originalOrderLine: true } } } });
        if (!selection || selection.status !== 'OPEN' || selection.expiresAt <= new Date()) throw new AppError(409, 'EXCHANGE_SELECTION_EXPIRED', 'The exchange selection is unavailable or expired. Return to the original order and select the items again.');
        const original = await tx.order.findUnique({ where: { publicId: input.exchange.originalOrderId } });
        if (!original || original.id !== selection.originalOrderId) throw new AppError(422, 'EXCHANGE_ORDER_MISMATCH', 'The selected exchange items do not belong to the supplied original order.');
        if (!user.isAdministrator) { const originalStore = await tx.store.findUnique({ where: { id: original.storeId }, select: { publicId: true } }); if (!originalStore || !user.assignedStores.some((assigned) => assigned.id === originalStore.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot exchange items for the original order store.'); }
        const originalLock = await tx.$queryRaw<Array<{ id: number; version: number }>>`SELECT id, version FROM orders WHERE id = ${original.id} FOR UPDATE`;
        if (!originalLock[0]) throw new AppError(404, 'ORDER_NOT_FOUND', 'Original order not found.');
        const lockedSelection = await tx.$queryRaw<Array<{ status: string; expires_at: Date }>>`SELECT status, expires_at FROM exchange_selections WHERE id = ${selection.id} FOR UPDATE`;
        if (!lockedSelection[0] || lockedSelection[0].status !== 'OPEN' || lockedSelection[0].expires_at <= new Date()) throw new AppError(409, 'EXCHANGE_SELECTION_EXPIRED', 'This exchange selection has already been consumed or expired. Return to the original order and select the items again.');
        const selectedLineIds = selection.lines.map((line) => line.originalOrderLineId);
        const currentLines = await tx.orderLine.findMany({ where: { id: { in: selectedLineIds }, orderId: original.id } });
        if (currentLines.length !== selection.lines.length) throw new AppError(409, 'EXCHANGE_SELECTION_STALE', 'One or more selected original lines changed. Create a new exchange selection.');
        for (const selected of selection.lines) {
          const line = currentLines.find((candidate) => candidate.id === selected.originalOrderLineId)!;
          if (line.lineStatus?.toUpperCase() !== 'DELIVERED' || line.quantity !== selected.quantity) throw new AppError(409, 'EXCHANGE_SELECTION_STALE', 'One or more selected original lines are no longer eligible. Create a new exchange selection.');
        }
        const activeLinks = await tx.exchangeOrderLink.count({ where: { originalOrderLineId: { in: selectedLineIds }, status: { in: ['PROCESSING', 'EXCHANGED'] } } });
        if (activeLinks) throw new AppError(409, 'EXCHANGE_LINE_ALREADY_LINKED', 'One or more selected lines are already linked to an exchange.');
        exchangeOriginal = { id: original.id, publicId: original.publicId, number: original.number };
        exchangeLines = selection.lines.map((line) => ({ id: line.originalOrderLineId, publicId: line.originalOrderLine.publicId, quantity: line.quantity }));
      }
      let customerId: number | null = null; let addressId: number | null = null; let customerName: string | null = null; let customerPhone: string | null = null; let customerAlternativePhone: string | null = null; let addressSnapshot: string | null = null; let districtSnapshot: string | null = null;
      if (input.customer?.mode === 'existing') {
        const customer = await tx.customer.findUnique({ where: { publicId: input.customer.customerId }, include: { phones: { orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }] } } });
        if (!customer || customer.status !== 'ACTIVE') throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Active customer not found.');
        const address = await tx.customerAddress.findFirst({ where: { publicId: input.customer.addressId, customerId: customer.id } });
        if (!address) throw new AppError(422, 'INVALID_CUSTOMER_ADDRESS', 'Choose an address saved to this customer.');
        customerId = customer.id; addressId = address.id; customerName = customer.name; customerPhone = customer.phones.find((phone) => phone.isPrimary)?.phone ?? null; customerAlternativePhone = customer.phones.find((phone) => !phone.isPrimary)?.phone ?? null; addressSnapshot = [address.address, address.additionalInformation].filter(Boolean).join('\n'); districtSnapshot = address.district;
      } else if (input.customer?.mode === 'new') {
        const primaryNormalized = normalisePhone(input.customer.primaryPhone);
        const alternativeNormalized = input.customer.alternativePhone?.trim() ? normalisePhone(input.customer.alternativePhone) : null;
        if (alternativeNormalized && alternativeNormalized === primaryNormalized) throw new AppError(422, 'DUPLICATE_CUSTOMER_PHONE', 'Primary and alternative phone numbers must be different.');
        const customer = await tx.customer.create({ data: { name: input.customer.name, phones: { create: [
          { phone: input.customer.primaryPhone, normalisedPhone: primaryNormalized, phoneType: 'PRIMARY', isPrimary: true },
          ...(alternativeNormalized && input.customer.alternativePhone ? [{ phone: input.customer.alternativePhone, normalisedPhone: alternativeNormalized, phoneType: 'ALTERNATIVE', isPrimary: false }] : []),
        ] }, addresses: { create: { address: input.customer.address.address, district: input.customer.address.district, additionalInformation: input.customer.address.additionalInformation ?? null, isDefault: true } } }, include: { phones: true, addresses: true } });
        customerId = customer.id; addressId = customer.addresses[0]!.id; customerName = customer.name; customerPhone = customer.phones.find((phone) => phone.isPrimary)?.phone ?? null; customerAlternativePhone = customer.phones.find((phone) => !phone.isPrimary)?.phone ?? null; addressSnapshot = [customer.addresses[0]!.address, customer.addresses[0]!.additionalInformation].filter(Boolean).join('\n'); districtSnapshot = customer.addresses[0]!.district;
      } else if (!isInStore) throw new AppError(422, 'CUSTOMER_REQUIRED', 'Online orders require a customer and delivery address.');
      if (!isInStore && (!customerPhone || !addressSnapshot || !districtSnapshot)) throw new AppError(422, 'CUSTOMER_ADDRESS_REQUIRED', 'Online orders require a valid phone number and address.');
      const variants = await tx.productVariant.findMany({ where: { publicId: { in: input.lines.map((line) => line.variantId) }, status: 'ACTIVE', product: { status: 'ACTIVE' } }, include: { product: true } });
      if (variants.length !== input.lines.length) throw new AppError(422, 'INVALID_VARIANT', 'One or more selected variants are unavailable.');
      const variantMap = new Map(variants.map((variant) => [variant.publicId, variant]));
      const lineInputs = input.lines.map((line) => {
        const variant = variantMap.get(line.variantId)!;
        const listPrice = variant.sellingPrice ?? variant.product.sellingPrice;
        const discountPrice = variant.discountPrice ?? variant.product.discountPrice;
        const defaultUnitPrice = discountPrice ?? listPrice;
        if (defaultUnitPrice.isNegative()) throw new AppError(422, 'INVALID_CATALOG_PRICE', 'Catalog prices cannot be negative.');
        const unitPrice = line.unitPrice ?? defaultUnitPrice.toFixed(2);
        if (new Decimal(unitPrice).comparedTo(defaultUnitPrice) !== 0 && !user.permissions.includes('orders.edit_price')) throw new AppError(403, 'PRICE_OVERRIDE_FORBIDDEN', 'You cannot change catalog prices.');
        return { line, variant, listPrice: listPrice.toFixed(2), unitPrice, lineDiscount: line.lineDiscount ? { type: line.lineDiscount.type.toUpperCase() as 'FIXED' | 'PERCENTAGE', value: line.lineDiscount.value } : null };
      });
      const orderDiscount = input.orderDiscount ? { type: input.orderDiscount.type.toUpperCase() as 'FIXED' | 'PERCENTAGE', value: input.orderDiscount.value } : null;
      const totals = calculateOrderTotals(lineInputs.map(({ line, unitPrice, lineDiscount }) => ({ quantity: line.quantity, unitPrice, lineDiscount })), orderDiscount, isInStore ? '0.00' : input.deliveryCharge ?? '0.00');
      const availability: Array<{ variantId: string; sku: string; required: number; available: number }> = [];
      let short = false;
      const ordered = [...lineInputs].sort((a, b) => a.variant.id - b.variant.id);
      for (const item of ordered) {
        await tx.inventoryBalance.upsert({ where: { storeId_variantId: { storeId: store.id, variantId: item.variant.id } }, update: {}, create: { storeId: store.id, variantId: item.variant.id } });
        const locked = await tx.$queryRaw<Array<{ on_hand: number; reserved: number }>>`SELECT on_hand, reserved FROM inventory_balances WHERE store_id = ${store.id} AND variant_id = ${item.variant.id} FOR UPDATE`;
        const balance = locked[0];
        if (!balance) throw new AppError(500, 'INVENTORY_BALANCE_MISSING', 'Could not lock the inventory balance.');
        const available = Math.max(0, balance.on_hand - balance.reserved);
        if (item.line.quantity > available) {
          availability.push({ variantId: item.variant.publicId, sku: item.variant.sku, required: item.line.quantity, available });
          short = true;
        }
      }
      if (isInStore && short) throw new AppError(409, 'INSUFFICIENT_AVAILABLE_STOCK', 'In-store sales cannot sell more than available stock.', undefined, { shortages: availability });
      const status = isInStore ? 'DELIVERED' : short ? 'PRE_ORDER' : 'PENDING';
      const sequence = await tx.systemSequence.upsert({ where: { key: 'order' }, create: { key: 'order', value: 1 }, update: { value: { increment: 1 } } });
      const number = `ORD-${String(sequence.value).padStart(6, '0')}`;
      const order = await tx.order.create({ data: {
        number, exchangeOriginalOrderId: exchangeOriginal?.id ?? null, isExchangeOrder: Boolean(exchangeOriginal), channel: input.channel.toUpperCase() as 'IN_STORE' | 'FACEBOOK' | 'INSTAGRAM' | 'WEBSITE' | 'PHONE' | 'MARKETPLACE' | 'OTHER', status, settlementStatus: isInStore ? 'NOT_APPLICABLE' : 'UNSETTLED', inventoryState: isInStore ? 'DEDUCTED' : 'NONE', storeId: store.id, customerId, addressId, customerNameSnapshot: customerName, customerPhoneSnapshot: customerPhone, customerAlternativePhoneSnapshot: customerAlternativePhone, addressSnapshot, districtSnapshot,
        orderDate, version: 1, grossProductAmount: totals.grossProductAmount, lineDiscountTotal: totals.lineDiscountTotal, orderDiscountType: orderDiscount?.type ?? null, orderDiscountValue: orderDiscount?.value ?? null, orderDiscountTotal: totals.orderDiscountTotal, netProductAmount: totals.netProductAmount, deliveryCharge: totals.deliveryCharge, customerCollectableAmount: totals.customerCollectableAmount, amountPaid: isInStore ? totals.customerCollectableAmount : null, amountPaidAt: isInStore ? orderDate : null, internalNote: input.internalNote ?? null, courierNote: input.courierNote ?? null,
        lines: { create: lineInputs.map((item, index) => ({ variantId: item.variant.id, productTitleSnapshot: item.variant.product.title, productSkuSnapshot: item.variant.product.sku, variantSkuSnapshot: item.variant.sku, variantLabelSnapshot: item.variant.title, quantity: item.line.quantity, lineStatus: isInStore ? 'DELIVERED' : null, listUnitPrice: item.listPrice, unitPrice: item.unitPrice, lineDiscountType: item.lineDiscount?.type ?? null, lineDiscountValue: item.lineDiscount?.value ?? null, lineDiscountTotal: totals.lines[index]!.lineDiscountTotal, netLineAmount: totals.lines[index]!.netLineAmount, costSnapshot: isInStore ? item.variant.averageCost : null, costSnapshotQuantity: isInStore ? item.line.quantity : 0, deliveredAt: isInStore ? orderDate : null })) },
      } });
      if (exchangeOriginal && input.exchange) {
        const completedImmediately = status === 'DELIVERED';
        for (const line of exchangeLines) {
          await tx.orderLine.update({ where: { id: line.id }, data: { lineStatus: completedImmediately ? 'EXCHANGED' : 'EXCHANGE_PROCESSING' } });
          await tx.exchangeOrderLink.create({ data: { originalOrderId: exchangeOriginal.id, exchangeOrderId: order.id, originalOrderLineId: line.id, quantity: line.quantity, status: completedImmediately ? 'EXCHANGED' : 'PROCESSING', createdBy: user.id, completedAt: completedImmediately ? orderDate : null } });
          await tx.orderStatusHistory.create({ data: { orderId: exchangeOriginal.id, orderLineId: line.id, fromStatus: 'DELIVERED', toStatus: completedImmediately ? 'EXCHANGED' : 'EXCHANGE_PROCESSING', changeSource: 'USER', reason: `Covered by exchange order ${number}`, actorUserId: user.id } });
        }
        const originalLines = await tx.orderLine.findMany({ where: { orderId: exchangeOriginal.id }, select: { lineStatus: true, inspectionStatus: true } });
        const originalStatus = deriveOrderStatus(originalLines.map((line) => ({ status: line.lineStatus, inspectionStatus: line.inspectionStatus })));
        await tx.order.update({ where: { id: exchangeOriginal.id }, data: { status: originalStatus, version: { increment: 1 } } });
        await tx.exchangeSelection.update({ where: { publicId: input.exchange.selectionId }, data: { status: 'CONSUMED', consumedByOrderId: order.id, consumedAt: new Date() } });
        await tx.activityLog.create({ data: { actorId: user.id, action: 'exchange.order_created', module: 'exchanges', referenceType: 'order', referenceId: order.publicId, requestId, beforeJson: { originalOrderId: exchangeOriginal.publicId }, afterJson: { originalOrderId: exchangeOriginal.publicId, originalOrderNumber: exchangeOriginal.number, linkCount: exchangeLines.length, originalOrderStatus: originalStatus, exchangeStatus: completedImmediately ? 'exchanged' : 'processing' } } });
      }
      if (isInStore) {
        for (const item of ordered) {
          await tx.inventoryBalance.update({ where: { storeId_variantId: { storeId: store.id, variantId: item.variant.id } }, data: { onHand: { decrement: item.line.quantity }, version: { increment: 1 } } });
          await tx.inventoryMovement.create({ data: { storeId: store.id, variantId: item.variant.id, bucket: 'ON_HAND', quantity: -item.line.quantity, type: 'IN_STORE_SALE', referenceType: 'order', referenceId: order.publicId, actorId: user.id } });
        }
      }
      await tx.orderStatusHistory.create({ data: { orderId: order.id, toStatus: status, changeSource: 'USER', actorUserId: user.id, reason: isInStore ? 'In-store order created and sold.' : null } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'order.created', module: 'orders', referenceType: 'order', referenceId: order.publicId, requestId, afterJson: { orderNumber: number, status: status.toLowerCase(), lineCount: input.lines.length, total: totals.customerCollectableAmount } } });
      const response = { id: order.publicId, orderNumber: number, channel: input.channel, internalStatus: status.toLowerCase(), courierStatus: null, settlementStatus: isInStore ? 'not_applicable' : 'unsettled', storeId: store.publicId, customerSnapshot: { name: customerName, primaryPhone: customerPhone }, totals: { grossProductAmount: totals.grossProductAmount, lineDiscountTotal: totals.lineDiscountTotal, orderDiscountTotal: totals.orderDiscountTotal, netProductAmount: totals.netProductAmount, deliveryCharge: totals.deliveryCharge, customerCollectableAmount: totals.customerCollectableAmount, amountPaid: isInStore ? totals.customerCollectableAmount : null }, inventoryState: isInStore ? 'deducted' : 'none', exchange: exchangeOriginal ? { originalOrderId: exchangeOriginal.publicId, originalOrderNumber: exchangeOriginal.number } : null, version: 1 };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId, result.replay ? 200 : 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'ORDER_CONFLICT', 'The order number or idempotency key already exists.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
