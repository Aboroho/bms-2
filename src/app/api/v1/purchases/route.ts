import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { plannedLineTotal } from '@/backend/modules/purchasing/domain/purchase';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const querySchema = z.object({ page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().refine((n) => [10, 25, 50, 100].includes(n)).default(25), search: z.string().trim().max(100).optional(), status: z.enum(['PENDING', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED']).optional(), storeId: z.string().optional() });
const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const createSchema = z.object({ supplierId: z.string().min(1), receivingStoreId: z.string().min(1), purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), supplierInvoiceNumber: z.string().trim().max(100).nullable().optional(), note: z.string().max(5000).nullable().optional(), lines: z.array(z.object({ variantId: z.string().min(1), quantityOrdered: z.number().int().min(1).max(100000), plannedUnitCost: money.nullable().optional() }).strict()).min(1).max(500) }).strict();

function dateOnly(value: string) { const date = new Date(`${value}T00:00:00.000Z`); return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date; }

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('purchases.view');
    const params = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!params.success) throw new AppError(400, 'INVALID_QUERY', 'One or more purchase filters are invalid.');
    const { page, perPage, search, status, storeId } = params.data;
    const store = storeId ? await db.store.findUnique({ where: { publicId: storeId } }) : undefined;
    if (storeId && !store) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found.');
    if (store && !user.isAdministrator && !user.assignedStores.some((item) => item.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot view purchases for this store.');
    // Resolve assigned-store IDs before querying; public IDs are never treated as database keys.
    const visibleStores = !user.isAdministrator && !store ? await db.store.findMany({ where: { publicId: { in: user.assignedStores.map((item) => item.id) } }, select: { id: true } }) : [];
    const scopedWhere = { ...(status ? { status } : {}), ...(store ? { storeId: store.id } : !user.isAdministrator ? { storeId: { in: visibleStores.map((item) => item.id) } } : {}), ...(search ? { OR: [{ number: { contains: search } }, { supplierNameSnapshot: { contains: search } }, { supplierInvoiceNumber: { contains: search } }] } : {}) };
    const [rows, totalItems] = await db.$transaction([db.purchase.findMany({ where: scopedWhere, include: { supplier: true, store: true, lines: true, batches: { select: { id: true } } }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * perPage, take: perPage }), db.purchase.count({ where: scopedWhere })]);
    const data = rows.map((purchase) => ({ id: purchase.publicId, number: purchase.number, supplier: { id: purchase.supplier.publicId, name: purchase.supplierNameSnapshot }, store: { id: purchase.store.publicId, name: purchase.store.name }, status: purchase.status.toLowerCase(), purchaseDate: purchase.purchaseDate.toISOString().slice(0, 10), supplierInvoiceNumber: purchase.supplierInvoiceNumber, lineCount: purchase.lines.length, receiptCount: purchase.batches.length, orderedTotal: user.permissions.includes('costs.view') ? purchase.orderedTotal.toFixed(2) : undefined, version: purchase.version, createdAt: purchase.createdAt.toISOString() }));
    return Response.json({ data, meta: { page, perPage, totalItems, totalPages: Math.ceil(totalItems / perPage), requestId } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('purchases.create');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the purchase details.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data; const purchaseDate = dateOnly(input.purchaseDate);
    if (!purchaseDate) throw new AppError(422, 'INVALID_PURCHASE_DATE', 'Enter a valid purchase date.');
    if (new Set(input.lines.map((line) => line.variantId)).size !== input.lines.length) throw new AppError(422, 'DUPLICATE_PURCHASE_LINE', 'Each variant may appear only once in a purchase.');
    const digest = hashRequest(input); const scope = `purchase.create:${user.id}`;
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) {
        if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.');
        return { data: previous.responseJson as object, replay: true };
      }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const [supplier, store] = await Promise.all([tx.supplier.findUnique({ where: { publicId: input.supplierId } }), tx.store.findUnique({ where: { publicId: input.receivingStoreId } })]);
      if (!supplier || supplier.status !== 'ACTIVE') throw new AppError(404, 'SUPPLIER_NOT_FOUND', 'Active supplier not found.');
      if (!store || store.status !== 'ACTIVE') throw new AppError(404, 'STORE_NOT_FOUND', 'Active receiving store not found.');
      if (!user.isAdministrator && !user.assignedStores.some((item) => item.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You are not assigned to the receiving store.');
      const variants = await tx.productVariant.findMany({ where: { publicId: { in: input.lines.map((line) => line.variantId) }, status: 'ACTIVE' }, include: { product: true } });
      if (variants.length !== input.lines.length) throw new AppError(422, 'INVALID_VARIANT', 'One or more selected variants are unavailable.');
      const variantMap = new Map(variants.map((variant) => [variant.publicId, variant]));
      const lines = input.lines.map((line) => {
        const variant = variantMap.get(line.variantId)!;
        const defaultCost = variant.purchaseCost ?? variant.product.purchaseCost;
        const unitCost = user.permissions.includes('costs.view') && line.plannedUnitCost ? line.plannedUnitCost : defaultCost.toFixed(2);
        return { variantId: variant.id, productTitleSnapshot: variant.product.title, variantSkuSnapshot: variant.sku, variantLabelSnapshot: variant.title, orderedQuantity: line.quantityOrdered, unitCost, lineTotal: plannedLineTotal(line.quantityOrdered, unitCost) };
      });
      const orderedTotal = lines.reduce((sum, line) => sum.plus(line.lineTotal), new Decimal(0)).toFixed(2);
      const sequence = await tx.systemSequence.upsert({ where: { key: 'purchase' }, create: { key: 'purchase', value: 1 }, update: { value: { increment: 1 } } });
      const number = `PUR-${String(sequence.value).padStart(6, '0')}`;
      const purchase = await tx.purchase.create({ data: { number, supplierId: supplier.id, supplierNameSnapshot: supplier.name, supplierPhoneSnapshot: supplier.phone, storeId: store.id, purchaseDate, supplierInvoiceNumber: input.supplierInvoiceNumber ?? null, note: input.note ?? null, orderedTotal, lines: { create: lines } } });
      const response = { id: purchase.publicId, number: purchase.number, status: 'pending', lineCount: lines.length, orderedTotal: user.permissions.includes('costs.view') ? orderedTotal : undefined, version: purchase.version };
      await tx.activityLog.create({ data: { actorId: user.id, action: 'purchase.created', module: 'purchasing', referenceType: 'purchase', referenceId: purchase.publicId, requestId, afterJson: { number, lineCount: lines.length } } });
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId, result.replay ? 200 : 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'DUPLICATE_PURCHASE', 'The request conflicts with an existing purchase or idempotency record.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
