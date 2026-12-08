import { randomUUID } from 'node:crypto';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { success, toErrorResponse } from '@/backend/shared/http/errors';

export async function GET() {
  const requestId = randomUUID();
  try {
    const user = await requireUser();
    const storeScope = user.isAdministrator ? undefined : { publicId: { in: user.assignedStores.map((store) => store.id) } };
    const [productCount, variantCount, balances, activeOrders, pendingPurchases, lowVariants, stores] = await db.$transaction([
      db.product.count({ where: { status: 'ACTIVE' } }),
      db.productVariant.count({ where: { status: 'ACTIVE' } }),
      db.inventoryBalance.findMany({ where: storeScope ? { store: storeScope } : {}, select: { onHand: true, reserved: true, pendingInspection: true } }),
      db.order.count({ where: { ...(storeScope ? { store: storeScope } : {}), status: { in: ['PENDING', 'PRE_ORDER', 'ON_HOLD', 'CONFIRMED', 'READY_TO_DISPATCH', 'DISPATCHED'] } } }),
      db.purchase.count({ where: { ...(storeScope ? { store: storeScope } : {}), status: { in: ['PENDING', 'PARTIALLY_RECEIVED'] } } }),
      db.productVariant.findMany({ where: { status: 'ACTIVE' }, include: { balances: { select: { onHand: true, reserved: true } } }, take: 500, orderBy: { createdAt: 'desc' } }),
      db.store.findMany({ where: { status: 'ACTIVE' }, select: { publicId: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    const allStock = balances.reduce((sum, item) => sum + item.onHand, 0);
    const availableStock = balances.reduce((sum, item) => sum + item.onHand - item.reserved, 0);
    const pendingInspection = balances.reduce((sum, item) => sum + item.pendingInspection, 0);
    const settings = await db.businessSettings.findUnique({ where: { id: 1 }, select: { globalLowStock: true } });
    const thresholds = await db.productVariant.findMany({ where: { status: 'ACTIVE' }, select: { lowStockThreshold: true, balances: { select: { onHand: true, reserved: true } } } });
    const lowStockCount = thresholds.filter((item) => {
      const available = item.balances.reduce((sum, balance) => sum + balance.onHand - balance.reserved, 0);
      return available <= (item.lowStockThreshold ?? settings?.globalLowStock ?? 0);
    }).length;
    const recentLow = lowVariants.filter((item) => item.balances.reduce((sum, balance) => sum + balance.onHand - balance.reserved, 0) <= (item.lowStockThreshold ?? settings?.globalLowStock ?? 0)).slice(0, 5).map((item) => ({ id: item.publicId, sku: item.sku, title: item.title, available: item.balances.reduce((sum, balance) => sum + balance.onHand - balance.reserved, 0) }));
    return success({ summary: { productCount, variantCount, onHandUnits: allStock, availableUnits: availableStock, pendingInspection, activeOrders, pendingPurchases, lowStockCount }, lowStock: recentLow, stores }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
