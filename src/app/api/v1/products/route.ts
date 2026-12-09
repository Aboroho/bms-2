import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import Decimal from 'decimal.js';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const querySchema = z.object({ page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().refine((n) => [10, 25, 50, 100].includes(n)).default(25), search: z.string().trim().max(100).optional(), status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED', 'ALL']).default('ACTIVE'), categoryId: z.string().optional(), brandId: z.string().optional(), minPrice: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).optional(), maxPrice: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).optional(), hasDiscountPrice: z.enum(['true', 'false']).transform((value) => value === 'true').optional() }).refine((value) => !value.minPrice || !value.maxPrice || new Decimal(value.minPrice).lte(value.maxPrice));
const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).transform((n) => n);
const createSchema = z.object({ sku: z.string().trim().min(1).max(80), title: z.string().trim().min(1).max(180), description: z.string().max(10000).optional(), categoryId: z.string().min(1), brandId: z.string().optional(), purchaseCost: money.default('0.00'), sellingPrice: money, discountPrice: money.nullable().optional(), imageUrl: z.string().url().max(2048).nullable().optional(), variants: z.array(z.object({ sku: z.string().trim().min(1).max(100), title: z.string().trim().min(1).max(180), purchaseCost: money.nullable().optional(), sellingPrice: money.nullable().optional(), discountPrice: money.nullable().optional(), lowStockThreshold: z.number().int().nonnegative().nullable().optional() })).min(1).max(100) }).strict();

function slugify(title: string) { return title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 190); }

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('products.view');
    const params = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!params.success) throw new AppError(400, 'INVALID_QUERY', 'One or more list filters are invalid.');
    const { page, perPage, search, status = 'ACTIVE', categoryId, brandId, minPrice, maxPrice, hasDiscountPrice } = params.data;
    const where = { ...(status !== 'ALL' ? { status } : {}), ...(categoryId ? { category: { publicId: categoryId } } : {}), ...(brandId ? { brand: { publicId: brandId } } : {}), ...(minPrice || maxPrice ? { sellingPrice: { ...(minPrice ? { gte: minPrice } : {}), ...(maxPrice ? { lte: maxPrice } : {}) } } : {}), ...(hasDiscountPrice === undefined ? {} : { discountPrice: hasDiscountPrice ? { not: null } : null }), ...(search ? { OR: [{ title: { contains: search } }, { sku: { contains: search } }, { variants: { some: { sku: { contains: search } } } }] } : {}) };
    const [rows, totalItems] = await db.$transaction([
      db.product.findMany({ where, include: { category: true, brand: true, variants: { include: { balances: true } } }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * perPage, take: perPage }),
      db.product.count({ where }),
    ]);
    const data = rows.map((product) => ({
      id: product.publicId, sku: product.sku, title: product.title, slug: product.slug, description: product.description,
      category: product.category && { id: product.category.publicId, name: product.category.name }, brand: product.brand && { id: product.brand.publicId, name: product.brand.name },
      sellingPrice: product.sellingPrice.toFixed(2), discountPrice: product.discountPrice?.toFixed(2) ?? null, imageUrl: product.imageUrl, status: product.status.toLowerCase(), version: product.version,
      ...(user.permissions.includes('costs.view') ? { purchaseCost: product.purchaseCost.toFixed(2) } : {}),
      variants: product.variants.map((variant) => ({ id: variant.publicId, sku: variant.sku, title: variant.title, sellingPrice: (variant.sellingPrice ?? product.sellingPrice).toFixed(2), discountPrice: (variant.discountPrice ?? product.discountPrice)?.toFixed(2) ?? null, stock: variant.balances.reduce((sum, balance) => sum + balance.onHand, 0), reserved: variant.balances.reduce((sum, balance) => sum + balance.reserved, 0), ...(user.permissions.includes('costs.view') ? { purchaseCost: (variant.purchaseCost ?? product.purchaseCost).toFixed(2), averageCost: variant.averageCost.toFixed(2) } : {}) })),
    }));
    return Response.json({ data, meta: { page, perPage, totalItems, totalPages: Math.ceil(totalItems / perPage), sort: 'createdAt', direction: 'desc', requestId } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('products.create');
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the product details and try again.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data;
    if (!user.permissions.includes('costs.view') && (new Decimal(input.purchaseCost).gt(0) || input.variants.some((variant) => variant.purchaseCost && new Decimal(variant.purchaseCost).gt(0)))) throw new AppError(403, 'COST_WRITE_FORBIDDEN', 'Cost fields require costs.view permission.');
    const catalogSkus = [input.sku, ...input.variants.map((variant) => variant.sku)];
    if (new Set(catalogSkus.map((sku) => sku.toLowerCase())).size !== catalogSkus.length) throw new AppError(422, 'DUPLICATE_CATALOG_SKU', 'Product and variant SKUs must be unique.');
    if (input.discountPrice && new Decimal(input.discountPrice).gt(input.sellingPrice)) throw new AppError(422, 'INVALID_DISCOUNT', 'Discount cannot exceed the product amount.', { discountPrice: ['Discount cannot exceed the product amount.'] });
    if (new Set(input.variants.map((variant) => variant.sku)).size !== input.variants.length) throw new AppError(422, 'DUPLICATE_VARIANT', 'Variant SKUs must be unique.');
    for (const variant of input.variants) {
      const effectivePrice = variant.sellingPrice ?? input.sellingPrice;
      if (variant.discountPrice && new Decimal(variant.discountPrice).gt(effectivePrice)) throw new AppError(422, 'INVALID_DISCOUNT', 'Discount cannot exceed the product amount.');
    }
    const product = await db.$transaction(async (tx) => {
      if (await tx.product.findFirst({ where: { sku: { in: catalogSkus } } }) || await tx.productVariant.findFirst({ where: { sku: { in: catalogSkus } } })) throw new AppError(409, 'DUPLICATE_CATALOG_SKU', 'Product or variant SKU is already in use.');
      if (input.categoryId) { const category = await tx.category.findUnique({ where: { publicId: input.categoryId } }); if (!category || category.status !== 'ACTIVE') throw new AppError(422, 'INVALID_CATEGORY', 'Choose an active category.'); }
      if (input.brandId) { const brand = await tx.brand.findUnique({ where: { publicId: input.brandId } }); if (!brand || brand.status !== 'ACTIVE') throw new AppError(422, 'INVALID_BRAND', 'Choose an active brand.'); }
      const record = await tx.product.create({ data: {
        sku: input.sku, title: input.title, slug: slugify(input.title), description: input.description,
        category: input.categoryId ? { connect: { publicId: input.categoryId } } : undefined,
        brand: input.brandId ? { connect: { publicId: input.brandId } } : undefined,
        purchaseCost: user.permissions.includes('costs.view') ? input.purchaseCost : '0.00', sellingPrice: input.sellingPrice, discountPrice: input.discountPrice ?? null, imageUrl: input.imageUrl ?? null,
        variants: { create: input.variants.map((variant) => ({ sku: variant.sku, title: variant.title, purchaseCost: user.permissions.includes('costs.view') ? variant.purchaseCost ?? null : null, sellingPrice: variant.sellingPrice ?? null, discountPrice: variant.discountPrice ?? null, lowStockThreshold: variant.lowStockThreshold ?? null, imageUrl: input.imageUrl ?? null })) },
      }, include: { variants: true } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'product.created', module: 'catalog', referenceType: 'product', referenceId: record.publicId, requestId, afterJson: { sku: record.sku, title: record.title } } });
      return record;
    });
    return success({ id: product.publicId, sku: product.sku, title: product.title, variantCount: product.variants.length }, requestId, 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'DUPLICATE_PRODUCT_IDENTIFIER', 'SKU or slug is already in use.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
