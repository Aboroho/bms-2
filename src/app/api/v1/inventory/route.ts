import { NextRequest } from "next/server";
import { db } from "@/backend/infrastructure-database";
import { requireUser } from "@/backend/modules/auth/application/session";
import { api } from "@/backend/shared/http";
export async function GET(request: NextRequest) {
  return api(request, async () => {
    const user = await requireUser("inventory.view");
    const storeId = request.nextUrl.searchParams.get("storeId");
    const search = request.nextUrl.searchParams.get("search")?.trim();
    const page = Math.max(1, Number(request.nextUrl.searchParams.get("page") ?? 1));
    const requestedSize = Number(request.nextUrl.searchParams.get("perPage") ?? 25);
    const perPage = [10,25,50,100].includes(requestedSize) ? requestedSize : 25;
    const where = { active: true, product: { active: true, ...(search ? { OR: [{ name: { contains: search } }, { sku: { contains: search } }] } : {}) }, ...(search ? { OR: [{ sku: { contains: search } }, { label: { contains: search } }] } : {}) };
    const [variants, totalItems, settings] = await Promise.all([
      db.productVariant.findMany({ where, include: { product: true, balances: { where: storeId ? { storeId } : undefined, include: { store: { select: { id: true, name: true } } } } }, orderBy: { sku: "asc" }, skip: (page - 1) * perPage, take: perPage }),
      db.productVariant.count({ where }), db.businessSetting.findUnique({ where: { id: 1 } }),
    ]);
    const canViewCosts = user.permissions.includes("*") || user.permissions.includes("costs.view");
    const data = variants.map((variant) => {
      const { balances, ...rest } = variant;
      return {
        ...rest,
        ...(canViewCosts ? {} : { averageCost: undefined, purchaseCost: undefined, product: { ...variant.product, purchaseCost: undefined } }),
        stock: balances.map((balance) => ({ store: balance.store, onHand: balance.onHand, reserved: balance.reserved, available: balance.onHand - balance.reserved, pendingInspection: balance.pendingInspection, damaged: balance.damaged, threshold: variant.lowStockThreshold ?? settings?.lowStockThreshold ?? 5 })),
      };
    });
    return { data, meta: { page, perPage, totalItems, totalPages: Math.ceil(totalItems / perPage) } };
  });
}
