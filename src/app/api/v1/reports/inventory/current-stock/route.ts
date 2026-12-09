import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('reports.view'); const search = new URL(request.url).searchParams;
    const storeParam = search.get('storeId');
    if (storeParam && !user.isAdministrator && !user.assignedStores.some((store) => store.id === storeParam)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot report on this store.');
    const authorizedIds = user.isAdministrator ? undefined : user.assignedStores.map((store) => store.id);
    const stores = await db.store.findMany({ where: { status: 'ACTIVE', ...(storeParam ? { publicId: storeParam } : authorizedIds ? { publicId: { in: authorizedIds } } : {}) }, orderBy: { name: 'asc' }, select: { id: true, publicId: true, name: true } });
    if (storeParam && !stores.length) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found or inactive.');
    const storeIds = stores.map((store) => store.id);
    const canSeeCosts = user.permissions.includes('costs.view'); const lowOnly = search.get('lowOnly') === 'true';
    const rawPage = Number(search.get('page') ?? 1); const rawPerPage = Number(search.get('perPage') ?? 50);
    const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 100000) : 1; const perPage = Number.isSafeInteger(rawPerPage) && rawPerPage > 0 ? Math.min(rawPerPage, 100) : 50;
    const settings = await db.businessSettings.findUnique({ where: { id: 1 }, select: { globalLowStock: true } }); const globalThreshold = settings?.globalLowStock ?? 5;
    if (!storeIds.length) return success({ rows: [], stores: stores.map((store) => ({ id: store.publicId, name: store.name })), canSeeCosts, meta: { page, perPage, totalItems: 0, totalPages: 0, dateBasis: 'current balances', lowOnly } }, requestId);
    const variants = await db.productVariant.findMany({
      where: { product: { status: { not: 'ARCHIVED' } } },
      orderBy: [{ product: { title: 'asc' } }, { sku: 'asc' }],
      include: {
        product: { include: { category: { select: { name: true } }, brand: { select: { name: true } } } },
        balances: { where: { storeId: { in: storeIds } }, select: { storeId: true, onHand: true, reserved: true, pendingInspection: true, damaged: true } },
      },
    });
    const rows = variants.map((variant) => {
      const balances = stores.map((store) => {
        const balance = variant.balances.find((item) => item.storeId === store.id);
        const onHand = balance?.onHand ?? 0; const reserved = balance?.reserved ?? 0; const available = onHand - reserved;
        const threshold = variant.lowStockThreshold ?? globalThreshold;
        return { storeId: store.publicId, storeName: store.name, onHand, reserved, available, pendingInspection: balance?.pendingInspection ?? 0, damaged: balance?.damaged ?? 0, lowStockThreshold: threshold, isLowStock: available <= threshold };
      });
      const available = balances.reduce((sum, balance) => sum + balance.available, 0); const onHand = balances.reduce((sum, balance) => sum + balance.onHand, 0); const threshold = variant.lowStockThreshold ?? globalThreshold;
      const averageCost = canSeeCosts ? variant.averageCost.toFixed(2) : undefined;
      const stockValue = canSeeCosts ? new Decimal(onHand).mul(variant.averageCost).toFixed(2) : undefined;
      return { id: variant.publicId, sku: variant.sku, title: variant.title, productTitle: variant.product.title, productStatus: variant.product.status.toLowerCase(), variantStatus: variant.status.toLowerCase(), category: variant.product.category?.name ?? null, brand: variant.product.brand?.name ?? null, imageUrl: variant.imageUrl ?? variant.product.imageUrl, available, lowStockThreshold: threshold, isLowStock: balances.some((balance) => balance.isLowStock), ...(averageCost !== undefined ? { averageCost } : {}), ...(stockValue !== undefined ? { stockValue } : {}), stores: balances };
    }).filter((row) => !lowOnly || row.isLowStock);
    const totalItems = rows.length; const paginated = rows.slice((page - 1) * perPage, page * perPage);
    return success({ rows: paginated, stores: stores.map((store) => ({ id: store.publicId, name: store.name })), canSeeCosts, meta: { page, perPage, totalItems, totalPages: Math.ceil(totalItems / perPage), dateBasis: 'current balances', lowOnly, storeId: storeParam } }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
