import { NextRequest } from "next/server";
import { db } from "@/backend/infrastructure-database";
import { requireUser } from "@/backend/modules/auth/application/session";
import { createOrder } from "@/backend/modules/orders/application/create-order";
import { api, bodyOf } from "@/backend/shared/http";
import { orderCreateSchema } from "@/shared/contracts/orders";
export async function GET(request: NextRequest) {
  return api(request, async () => {
    const user = await requireUser("orders.view");
    const canViewCosts = user.permissions.includes("*") || user.permissions.includes("costs.view");
    const page = Math.max(1, Number(request.nextUrl.searchParams.get("page") ?? 1));
    const perPageRaw = Number(request.nextUrl.searchParams.get("perPage") ?? 25);
    const perPage = [10,25,50,100].includes(perPageRaw) ? perPageRaw : 25;
    const storeIds = user.permissions.includes("*") ? undefined : user.assignedStores.map((s) => s.id);
    const statusQuery = request.nextUrl.searchParams.get("status")?.split(",").filter(Boolean);
    const search = request.nextUrl.searchParams.get("search")?.trim();
    const where = { ...(storeIds ? { storeId: { in: storeIds } } : {}), ...(statusQuery?.length ? { internalStatus: { in: statusQuery.map((s) => s.toUpperCase()) as never[] } } : {}), ...(search ? { OR: [{ orderNumber: { contains: search } }, { customerName: { contains: search } }, { customerPhone: { contains: search } }] } : {}) };
    const [data, totalItems] = await Promise.all([
      db.order.findMany({ where, include: { store: { select: { id: true, name: true } }, lines: true }, orderBy: { createdAt: "desc" }, skip: (page - 1) * perPage, take: perPage }),
      db.order.count({ where }),
    ]);
    const safeData = data.map((order) => ({ ...order, lines: order.lines.map(({ costSnapshot, ...line }) => ({ ...line, ...(canViewCosts ? { costSnapshot } : {}) })) }));
    return { data: safeData, meta: { page, perPage, totalItems, totalPages: Math.ceil(totalItems / perPage) } };
  });
}
export async function POST(request: NextRequest) {
  return api(request, async () => {
    const actor = await requireUser("orders.create");
    const input = await bodyOf(request, orderCreateSchema);
    const order = await createOrder(actor, input, request.headers.get("idempotency-key") ?? undefined);
    if (actor.permissions.includes("*") || actor.permissions.includes("costs.view")) return order;
    return { ...order, lines: "lines" in order && Array.isArray(order.lines) ? order.lines.map((line) => { const { costSnapshot: _cost, ...safe } = line as Record<string, unknown>; return safe; }) : undefined };
  }, 201);
}
