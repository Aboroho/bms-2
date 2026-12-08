import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { AppError, toErrorResponse } from '@/backend/shared/http/errors';

const querySchema = z.object({ page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().refine((n) => [10, 25, 50, 100].includes(n)).default(25), search: z.string().trim().max(100).optional(), storeId: z.string().optional(), lowStock: z.coerce.boolean().optional() });

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('inventory.view');
    const params = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!params.success) throw new AppError(400, 'INVALID_QUERY', 'One or more inventory filters are invalid.');
    const { page, perPage, search, storeId, lowStock } = params.data;
    const store = storeId ? await db.store.findUnique({ where: { publicId: storeId } }) : null;
    if (storeId && !store) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found.');
    if (store && !user.isAdministrator && !user.assignedStores.some((item) => item.id === store.publicId)) {
      // Inventory can be viewed read-only in other stores; store filters are therefore allowed.
    }
    const where = {
      status: 'ACTIVE' as const,
      ...(search ? { OR: [{ sku: { contains: search } }, { title: { contains: search } }, { product: { sku: { contains: search } } }, { product: { title: { contains: search } } }] } : {}),
      ...(store ? { balances: { some: { storeId: store.id } } } : {}),
    };
    const [variants, totalItems, settings, stores] = await db.$transaction([
      db.productVariant.findMany({ where, include: { product: true, balances: { include: { store: true }, ...(store ? { where: { storeId: store.id } } : {}) }, transferLines: { where: { transfer: { status: 'IN_TRANSIT' } }, select: { quantity: true } } }, orderBy: { createdAt: 'desc' }, ...(lowStock ? {} : { skip: (page - 1) * perPage, take: perPage }) }),
      db.productVariant.count({ where }), db.businessSettings.findUnique({ where: { id: 1 } }),
      db.store.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { publicId: true, name: true } }),
    ]);
    const rows = variants.map((variant) => {
      const balances = variant.balances.map((balance) => ({ storeId: balance.store.publicId, storeName: balance.store.name, onHand: balance.onHand, reserved: balance.reserved, available: balance.onHand - balance.reserved, pendingInspection: balance.pendingInspection, damaged: balance.damaged }));
      const onHand = balances.reduce((sum, item) => sum + item.onHand, 0);
      const reserved = balances.reduce((sum, item) => sum + item.reserved, 0);
      const available = onHand - reserved;
      const threshold = variant.lowStockThreshold ?? settings?.globalLowStock ?? 0;
      const pendingInspection = balances.reduce((sum, item) => sum + item.pendingInspection, 0);
      const damaged = balances.reduce((sum, item) => sum + item.damaged, 0);
      const inTransit = variant.transferLines.reduce((sum, line) => sum + line.quantity, 0);
      return { id: variant.publicId, sku: variant.sku, title: variant.title, product: { id: variant.product.publicId, title: variant.product.title }, stores: balances, onHand, reserved, available, pendingInspection, damaged, inTransit, threshold, stockStatus: available <= 0 ? 'out_of_stock' : available <= threshold ? 'low_stock' : 'in_stock', ...(user.permissions.includes('costs.view') ? { averageCost: variant.averageCost.toFixed(2), valuation: variant.averageCost.mul(onHand + pendingInspection + inTransit).toFixed(2) } : {}) };
    }).filter((row) => !lowStock || row.available <= row.threshold);
    const matchingTotal = lowStock ? rows.length : totalItems;
    const pageRows = lowStock ? rows.slice((page - 1) * perPage, page * perPage) : rows;
    return Response.json({ data: pageRows, meta: { page, perPage, totalItems: matchingTotal, totalPages: Math.ceil(matchingTotal / perPage), stores: stores.map((item) => ({ id: item.publicId, name: item.name })), requestId } },  { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return toErrorResponse(error, requestId); }
}
