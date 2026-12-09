import { NextRequest } from "next/server";
import { db } from "@/backend/infrastructure-database";
import { requireUser } from "@/backend/modules/auth/application/session";
import { api } from "@/backend/shared/http";
const statusLabels = ["PENDING","PRE_ORDER","ON_HOLD","CONFIRMED","READY_TO_DISPATCH","DISPATCHED","DELIVERED","PARTIALLY_DELIVERED","RETURN_PROCESSING","RETURNED","DAMAGED","EXCHANGE_PROCESSING","PARTIALLY_EXCHANGED","EXCHANGED","CANCELLED"] as const;
function dhakaTodayStart() { const dhaka = new Date(Date.now() + 6 * 60 * 60 * 1000); return new Date(Date.UTC(dhaka.getUTCFullYear(), dhaka.getUTCMonth(), dhaka.getUTCDate()) - 6 * 60 * 60 * 1000); }
export async function GET(request: NextRequest) {
 return api(request, async () => {
  const user = await requireUser();
  const stores = user.permissions.includes("*") ? undefined : user.assignedStores.map((s) => s.id);
  const storeFilter = stores ? { storeId: { in: stores } } : {};
  const today = dhakaTodayStart();
  const [todayOrders, todayRevenue, statusCounts, recentOrders, outstanding] = await Promise.all([
   db.order.count({ where: { ...storeFilter, createdAt: { gte: today } } }),
   db.order.aggregate({ where: { ...storeFilter, createdAt: { gte: today }, internalStatus: { not: "CANCELLED" } }, _sum: { total: true } }),
   Promise.all(statusLabels.map(async (status) => ({ status, count: await db.order.count({ where: { ...storeFilter, internalStatus: status } }) }))),
   db.order.findMany({ where: storeFilter, select: { id:true,orderNumber:true,customerName:true,internalStatus:true,total:true,createdAt:true,channel:true }, orderBy: { createdAt: "desc" }, take: 6 }),
   db.order.aggregate({ where: { ...storeFilter, internalStatus: { in: ["DELIVERED","PARTIALLY_DELIVERED"] }, settlementStatus: { in: ["UNSETTLED","IN_PAYMENT"] } }, _sum: { total: true }, _count: true }),
  ]);
  const balances = await db.inventoryBalance.findMany({ where: { ...(stores ? { storeId: { in: stores } } : {}), variant: { active: true } }, include: { variant: { include: { product: true } } } });
  const settings = await db.businessSetting.findUnique({ where: { id: 1 } });
  const threshold = settings?.lowStockThreshold ?? 5;
  const lowStockCount = balances.filter((b) => { const available = b.onHand - b.reserved; const limit = b.variant.lowStockThreshold ?? threshold; return available <= limit; }).length;
  return { todayOrders, todaySales: todayRevenue._sum.total?.toString() ?? "0.00", statusCounts, lowStockCount,
   outstandingSettlements: outstanding._sum.total?.toString() ?? "0.00", outstandingOrderCount: outstanding._count,
   recentOrders, storeCount: stores?.length ?? await db.store.count({ where: { active: true } }),
   inventoryUnitCount: balances.reduce((sum,b) => sum + b.onHand,0), currency: "BDT" };
 });
}
