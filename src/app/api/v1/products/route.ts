import { NextRequest } from "next/server";
import { db } from "@/backend/infrastructure-database";
import { requireUser } from "@/backend/modules/auth/application/session";
import { api, bodyOf } from "@/backend/shared/http";
import { conflict, forbidden, validationError } from "@/backend/shared/errors";
import { money } from "@/backend/shared/money";
import { listQuerySchema, productCreateSchema } from "@/shared/contracts/catalog";
export async function GET(request: NextRequest) {
  return api(request, async () => {
    const user = await requireUser("products.view");
    const canViewCosts = user.permissions.includes("*") || user.permissions.includes("costs.view");
    const query = listQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
    if (query.archived && !user.permissions.includes("*") && !user.permissions.includes("products.restore")) throw forbidden();
    if (query.includeInactive && !user.permissions.includes("*") && !user.permissions.includes("products.edit")) throw forbidden();
    const where = { ...(query.archived ? { archivedAt: { not: null } } : { archivedAt: null, ...(query.includeInactive ? {} : { active: true }) }), ...(query.search ? { OR: [{ name: { contains: query.search } }, { sku: { contains: query.search } }, { variants: { some: { sku: { contains: query.search } } } }] } : {}) };
    const [items, totalItems] = await Promise.all([
      db.product.findMany({ where, include: { variants: { where: { active: true }, include: { balances: { include: { store: { select: { id: true, name: true } } } } } }, category: true, brand: true }, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.perPage, take: query.perPage }),
      db.product.count({ where }),
    ]);
    return { data: items.map(({ variants, ...p }) => ({ ...p, ...(!canViewCosts ? { purchaseCost: undefined } : {}), variants: variants.map(({ balances, ...v }) => ({ ...v, ...(!canViewCosts ? { purchaseCost: undefined, averageCost: undefined } : {}), stock: balances.map((b) => ({ store: b.store, onHand: b.onHand, reserved: b.reserved, available: b.onHand - b.reserved })) })) })), meta: { page: query.page, perPage: query.perPage, totalItems, totalPages: Math.ceil(totalItems / query.perPage) } };
  });
}
export async function POST(request: NextRequest) {
  return api(request, async () => {
    const actor = await requireUser("products.create");
    const input = await bodyOf(request, productCreateSchema);
    if (input.discountPrice && money(input.discountPrice) > money(input.sellingPrice)) throw validationError("Discount price cannot exceed the regular selling price.");
    if (new Set(input.variants.map((v) => v.sku)).size !== input.variants.length) throw conflict("Variant SKUs must be unique.");
    const product = await db.$transaction(async (tx) => {
      const created = await tx.product.create({ data: {
        sku: input.sku, name: input.name, description: input.description, purchaseCost: input.purchaseCost, sellingPrice: input.sellingPrice,
        discountPrice: input.discountPrice ?? null, imageUrl: input.imageUrl, categoryId: input.categoryId, brandId: input.brandId,
        variants: { create: input.variants.map((v) => ({ sku: v.sku, label: v.label, attributes: v.attributes ?? undefined })) },
      }, include: { variants: true } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: "product.created", module: "products", resourceId: created.id, after: { sku: created.sku, variantCount: created.variants.length } } });
      return created;
    });
    const canViewCosts = actor.permissions.includes("*") || actor.permissions.includes("costs.view");
    return canViewCosts ? product : { ...product, purchaseCost: undefined, variants: product.variants.map((variant) => ({ ...variant, purchaseCost: undefined, averageCost: undefined })) };
  }, 201);
}
