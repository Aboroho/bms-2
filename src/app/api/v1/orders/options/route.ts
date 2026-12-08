import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { AppError, toErrorResponse } from '@/backend/shared/http/errors';

const schema = z.object({ storeId: z.string().optional(), search: z.string().trim().max(100).optional() });

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('orders.create');
    const params = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!params.success) throw new AppError(400, 'INVALID_QUERY', 'Order options filters are invalid.');
    const stores = user.isAdministrator ? await db.store.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' } }) : await db.store.findMany({ where: { publicId: { in: user.assignedStores.map((store) => store.id) }, status: 'ACTIVE' }, orderBy: { name: 'asc' } });
    let selectedStoreId: number | undefined;
    if (params.data.storeId) {
      const selected = stores.find((store) => store.publicId === params.data.storeId);
      if (!selected) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot create orders for this store.');
      selectedStoreId = selected.id;
    }
    const search = params.data.search;
    const products = await db.product.findMany({ where: { status: 'ACTIVE', ...(search ? { OR: [{ title: { contains: search } }, { sku: { contains: search } }, { variants: { some: { sku: { contains: search } } } }] } : {}) }, include: { variants: { where: { status: 'ACTIVE' }, include: { balances: { where: selectedStoreId ? { storeId: selectedStoreId } : undefined } } } }, orderBy: { title: 'asc' }, take: 500 });
    const data = products.flatMap((product) => product.variants.map((variant) => {
      const list = variant.sellingPrice ?? product.sellingPrice;
      const discount = variant.discountPrice ?? product.discountPrice;
      const balance = variant.balances[0];
      return { id: variant.publicId, sku: variant.sku, label: variant.title, productTitle: product.title, productSku: product.sku, listUnitPrice: list.toFixed(2), defaultUnitPrice: (discount ?? list).toFixed(2), available: balance ? Math.max(balance.onHand - balance.reserved, 0) : 0 };
    }));
    return Response.json({ data: { stores: stores.map((store) => ({ id: store.publicId, name: store.name })), variants: data }, meta: { requestId } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return toErrorResponse(error, requestId); }
}
