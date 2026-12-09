import { NextRequest } from "next/server";
import { db } from "@/backend/infrastructure-database";
import { requireUser } from "@/backend/modules/auth/application/session";
import { api } from "@/backend/shared/http";
import { validationError } from "@/backend/shared/errors";
export async function GET(request: NextRequest) { return api(request, async () => {
  await requireUser("inventory.view");
  const variantId = request.nextUrl.searchParams.get("variantId"); const storeId = request.nextUrl.searchParams.get("storeId");
  if (!variantId || !storeId) throw validationError("Choose a variant and store to view its movement history.");
  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page") ?? 1)); const requested = Number(request.nextUrl.searchParams.get("perPage") ?? 25); const perPage = [10,25,50,100].includes(requested) ? requested : 25;
  const where = { variantId, storeId }; const [movements,totalItems] = await Promise.all([
    db.inventoryMovement.findMany({ where, include: { variant: { select: { sku: true, label: true, product: { select: { name: true } } } }, store: { select: { id: true, name: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 5000 }),
    db.inventoryMovement.count({ where }),
  ]);
  const chronological = movements.slice().reverse();
  const baseline = movements.length && totalItems > movements.length ? await db.inventoryMovement.groupBy({ by: ["bucket"], where: { ...where, OR: [{ createdAt: { lt: chronological[0].createdAt } }, { createdAt: chronological[0].createdAt, id: { lt: chronological[0].id } }] }, _sum: { quantity: true } }) : [];
  const balances = new Map<string,number>(baseline.map((item) => [item.bucket,item._sum.quantity??0]));
  const withBalances = chronological.map((movement) => { const balance = (balances.get(movement.bucket) ?? 0) + movement.quantity; balances.set(movement.bucket,balance); return { ...movement, runningBalance: balance }; });
  return { data: withBalances.slice().reverse().slice((page-1)*perPage,page*perPage), meta: { page,perPage,totalItems,totalPages:Math.ceil(totalItems/perPage),truncated:totalItems>5000 } };
}); }
