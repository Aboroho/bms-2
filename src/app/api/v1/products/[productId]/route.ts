import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import Decimal from 'decimal.js';
import { db } from '@/backend/infrastructure/database/client';
import { Prisma } from '@/generated/prisma/client';
import { validateExternalImageUrl } from '@/backend/modules/catalog/domain/media';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ productId: string }> };
const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const imageUrlField = z.string().trim().max(2048).refine((value) => /^\/api\/v1\/media\/[A-Za-z0-9]{30}$/.test(value) || /^https?:\/\//i.test(value));
const patchSchema = z.object({ version: z.number().int().positive(), reason: z.string().trim().max(500).nullable().optional(), sku: z.string().trim().toUpperCase().min(1).max(30).regex(/^[A-Z0-9-]+$/).optional(), title: z.string().trim().min(1).max(180).optional(), description: z.string().max(10000).nullable().optional(), categoryId: z.string().min(1).nullable().optional(), brandId: z.string().min(1).nullable().optional(), purchaseCost: money.optional(), sellingPrice: money.optional(), discountPrice: money.nullable().optional(), imageUrl: imageUrlField.nullable().optional(), variants: z.array(z.object({ id: z.string().min(1), sku: z.string().trim().toUpperCase().min(1).max(100).regex(/^[A-Z0-9-]+$/).optional(), title: z.string().trim().min(1).max(180).optional(), purchaseCost: money.nullable().optional(), sellingPrice: money.nullable().optional(), discountPrice: money.nullable().optional(), lowStockThreshold: z.number().int().nonnegative().nullable().optional(), status: z.enum(['ACTIVE', 'INACTIVE']).optional() }).strict()).max(500).optional() }).strict();
function slugify(title: string) { return title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 190); }

export async function GET(_request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('products.view'); const { productId } = await params;
    const product = await db.product.findUnique({
      where: { publicId: productId },
      include: {
        category: { select: { publicId: true, name: true } },
        brand: { select: { publicId: true, name: true } },
        variants: { include: { balances: { include: { store: { select: { publicId: true, name: true } } } } }, orderBy: { id: 'asc' } },
      },
    });
    if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
    const variantAttributes = product.variants.length ? await db.$queryRaw<Array<{ variant_id: number; attribute_name: string; value_id: string; value: string; colour_hex: string | null }>>(Prisma.sql`SELECT pva.variant_id, a.name AS attribute_name, v.public_id AS value_id, v.value, v.colour_hex FROM product_variant_attribute_values pva JOIN product_attribute_values v ON v.id = pva.value_id JOIN product_attributes a ON a.id = v.attribute_id WHERE pva.variant_id IN (${Prisma.join(product.variants.map((variant) => variant.id))}) ORDER BY a.name ASC, v.position ASC`) : [];
    const canSeeCosts = user.permissions.includes('costs.view');
    return success({ id: product.publicId, sku: product.sku, title: product.title, slug: product.slug, description: product.description, category: product.category, brand: product.brand, purchaseCost: canSeeCosts ? product.purchaseCost.toFixed(2) : undefined, sellingPrice: product.sellingPrice.toFixed(2), discountPrice: product.discountPrice?.toFixed(2) ?? null, imageUrl: product.imageUrl, status: product.status.toLowerCase(), version: product.version, variants: product.variants.map((variant) => ({ id: variant.publicId, sku: variant.sku, title: variant.title, attributes: variantAttributes.filter((item) => item.variant_id === variant.id).map((item) => ({ name: item.attribute_name, valueId: item.value_id, value: item.value, colourHex: item.colour_hex })), status: variant.status.toLowerCase(), purchaseCost: canSeeCosts ? variant.purchaseCost?.toFixed(2) ?? null : undefined, averageCost: canSeeCosts ? variant.averageCost.toFixed(2) : undefined, sellingPrice: variant.sellingPrice?.toFixed(2) ?? null, discountPrice: variant.discountPrice?.toFixed(2) ?? null, lowStockThreshold: variant.lowStockThreshold, version: variant.version, balances: variant.balances.map((balance) => ({ store: balance.store, onHand: balance.onHand, reserved: balance.reserved, pendingInspection: balance.pendingInspection, damaged: balance.damaged })) })) }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function PATCH(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('products.edit');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check product and variant fields.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data; const { productId } = await params;
    if (input.imageUrl && !/^\/api\/v1\/media\/[A-Za-z0-9]{30}$/.test(input.imageUrl)) { try { input.imageUrl = await validateExternalImageUrl(input.imageUrl); } catch (error) { throw new AppError(422, 'INVALID_IMAGE_URL', error instanceof Error ? error.message : 'Image URL is not allowed.'); } }
    if (!user.permissions.includes('costs.view') && (input.purchaseCost !== undefined || input.variants?.some((variant) => variant.purchaseCost !== undefined))) throw new AppError(403, 'COST_WRITE_FORBIDDEN', 'Cost fields require costs.view permission.');
    if (input.discountPrice && input.sellingPrice && new Decimal(input.discountPrice).gte(input.sellingPrice)) throw new AppError(422, 'INVALID_DISCOUNT', 'Discount price must be lower than selling price.');
    if (input.variants && new Set(input.variants.map((variant) => variant.id)).size !== input.variants.length) throw new AppError(422, 'DUPLICATE_VARIANT_UPDATE', 'Each variant may be updated only once.');
    const digest = hashRequest(input); const scope = `product.update:${user.id}:${productId}`;
    const result = await db.$transaction(async (tx) => {
      const prior = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (prior && prior.expiresAt > new Date()) { if (prior.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: prior.responseJson as object, replay: true }; }
      if (prior) await tx.idempotencyRecord.delete({ where: { id: prior.id } });
      const found = await tx.product.findUnique({ where: { publicId: productId }, include: { variants: true } });
      if (!found) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
      const locked = await tx.$queryRaw<Array<{ version: number }>>`SELECT version FROM products WHERE id = ${found.id} FOR UPDATE`;
      if (!locked[0]) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
      if (locked[0].version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This product changed. Reload before saving.', undefined, { currentVersion: locked[0].version });
      if (input.categoryId) { const category = await tx.category.findUnique({ where: { publicId: input.categoryId } }); if (!category || category.status !== 'ACTIVE') throw new AppError(422, 'INVALID_CATEGORY', 'Choose an active category.'); }
      if (input.brandId) { const brand = await tx.brand.findUnique({ where: { publicId: input.brandId } }); if (!brand || brand.status !== 'ACTIVE') throw new AppError(422, 'INVALID_BRAND', 'Choose an active brand.'); }
      const variantMap = new Map(found.variants.map((variant) => [variant.publicId, variant]));
      const requestedSkus = [input.sku, ...(input.variants ?? []).map((variant) => variant.sku)].filter((sku): sku is string => sku !== undefined);
      if (new Set(requestedSkus.map((sku) => sku.toLowerCase())).size !== requestedSkus.length) throw new AppError(422, 'DUPLICATE_CATALOG_SKU', 'Product and variant SKUs must be unique.');
      for (const sku of requestedSkus) {
        if (input.sku === sku) {
          if (await tx.productVariant.findFirst({ where: { sku } })) throw new AppError(409, 'DUPLICATE_CATALOG_SKU', 'SKU is already used by a variant.');
          if (await tx.product.findFirst({ where: { sku, id: { not: found.id } } })) throw new AppError(409, 'DUPLICATE_CATALOG_SKU', 'SKU is already used by another product.');
        }
        const updatedVariant = input.variants?.find((variant) => variant.sku === sku);
        if (updatedVariant) {
          if (await tx.product.findFirst({ where: { sku } })) throw new AppError(409, 'DUPLICATE_CATALOG_SKU', 'SKU is already used by a product.');
          if (await tx.productVariant.findFirst({ where: { sku, id: { not: variantMap.get(updatedVariant.id)!.id } } })) throw new AppError(409, 'DUPLICATE_CATALOG_SKU', 'SKU is already used by another variant.');
        }
      }
      if (input.variants?.some((variant) => !variantMap.has(variant.id))) throw new AppError(422, 'INVALID_PRODUCT_VARIANT', 'One or more variants do not belong to this product.');
      const newSellingPrice = input.sellingPrice ?? found.sellingPrice.toFixed(2);
      const newDiscountPrice = input.discountPrice === undefined ? found.discountPrice?.toFixed(2) ?? null : input.discountPrice;
      if (newDiscountPrice && new Decimal(newDiscountPrice).gte(newSellingPrice)) throw new AppError(422, 'INVALID_DISCOUNT', 'Discount price must be lower than selling price.');
      const variants = input.variants ?? [];
      const requestedVariantChanges = new Map(variants.map((change) => [change.id, change]));
      for (const current of found.variants) {
        const update = requestedVariantChanges.get(current.publicId);
        const effectiveSelling = update?.sellingPrice == null ? current.sellingPrice?.toFixed(2) ?? newSellingPrice : update.sellingPrice;
        const effectiveDiscount = update?.discountPrice === undefined ? current.discountPrice?.toFixed(2) ?? newDiscountPrice : update.discountPrice ?? newDiscountPrice;
        if (effectiveDiscount && new Decimal(effectiveDiscount).gte(effectiveSelling)) throw new AppError(422, 'INVALID_DISCOUNT', `${current.sku} discount price must be lower than its selling price.`);
      }
      const variantChanges = new Map(variants.map((change) => [change.id, change]));
      const updatedActiveCount = found.variants.filter((variant) => (variantChanges.get(variant.publicId)?.status ?? variant.status) === 'ACTIVE').length;
      if (updatedActiveCount < 1) throw new AppError(422, 'ACTIVE_VARIANT_REQUIRED', 'A product must retain at least one active variant.');
      const updated = await tx.product.update({ where: { id: found.id }, data: { ...(input.sku !== undefined ? { sku: input.sku } : {}), ...(input.title !== undefined ? { title: input.title, slug: slugify(input.title) } : {}), ...(input.description !== undefined ? { description: input.description } : {}), ...(input.categoryId !== undefined ? { categoryId: input.categoryId ? (await tx.category.findUniqueOrThrow({ where: { publicId: input.categoryId }, select: { id: true } })).id : null } : {}), ...(input.brandId !== undefined ? { brandId: input.brandId ? (await tx.brand.findUniqueOrThrow({ where: { publicId: input.brandId }, select: { id: true } })).id : null } : {}), ...(input.purchaseCost !== undefined ? { purchaseCost: input.purchaseCost } : {}), ...(input.sellingPrice !== undefined ? { sellingPrice: input.sellingPrice } : {}), ...(input.discountPrice !== undefined ? { discountPrice: input.discountPrice } : {}), ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}), version: { increment: 1 } } });
      for (const change of variants) {
        const current = variantMap.get(change.id)!;
        await tx.productVariant.update({ where: { id: current.id }, data: { ...(change.sku !== undefined ? { sku: change.sku } : {}), ...(change.title !== undefined ? { title: change.title } : {}), ...(change.purchaseCost !== undefined ? { purchaseCost: change.purchaseCost } : {}), ...(change.sellingPrice !== undefined ? { sellingPrice: change.sellingPrice } : {}), ...(change.discountPrice !== undefined ? { discountPrice: change.discountPrice } : {}), ...(change.lowStockThreshold !== undefined ? { lowStockThreshold: change.lowStockThreshold } : {}), ...(change.status !== undefined ? { status: change.status } : {}), version: { increment: 1 } } });
      }
      await tx.activityLog.create({ data: { actorId: user.id, action: 'product.updated', module: 'catalog', referenceType: 'product', referenceId: found.publicId, reason: input.reason ?? null, requestId, beforeJson: { sku: found.sku, title: found.title, version: found.version }, afterJson: { sku: updated.sku, title: updated.title, version: updated.version, updatedVariantCount: variants.length } } });
      const response = { id: updated.publicId, sku: updated.sku, title: updated.title, status: updated.status.toLowerCase(), version: updated.version };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'DUPLICATE_PRODUCT_IDENTIFIER', 'SKU or slug is already in use.'), requestId);
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2034') return toErrorResponse(new AppError(409, 'PRODUCT_CONFLICT', 'This product conflicts with another change. Reload and try again.'), requestId);
    return toErrorResponse(error, requestId);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('products.delete'); const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const body = z.object({ confirmation: z.literal(true), reason: z.string().trim().min(5).max(500) }).strict().safeParse(await request.json());
    if (!body.success) throw new AppError(422, 'VALIDATION_ERROR', 'Confirm deletion and provide a reason.');
    const { productId } = await params; const { reason } = body.data; const digest = hashRequest(body.data); const scope = `product.delete:${user.id}:${productId}`;
    const result = await db.$transaction(async (tx) => {
      const prior = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (prior && prior.expiresAt > new Date()) { if (prior.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: prior.responseJson as object, replay: true }; }
      if (prior) await tx.idempotencyRecord.delete({ where: { id: prior.id } });
      const product = await tx.product.findUnique({ where: { publicId: productId }, include: { variants: { select: { id: true } } } });
      if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
      const ids = product.variants.map((variant) => variant.id);
      const [orders, purchases, transfers, receipts, movements, balances, reservations] = await Promise.all([
        tx.orderLine.count({ where: { variantId: { in: ids } } }), tx.purchaseLine.count({ where: { variantId: { in: ids } } }), tx.transferLine.count({ where: { variantId: { in: ids } } }), tx.receivingBatchLine.count({ where: { variantId: { in: ids } } }), tx.inventoryMovement.count({ where: { variantId: { in: ids } } }), tx.inventoryBalance.count({ where: { variantId: { in: ids } } }), tx.orderStockReservation.count({ where: { variantId: { in: ids } } }),
      ]);
      if (orders + purchases + transfers + receipts + movements + balances + reservations > 0) throw new AppError(409, 'PRODUCT_HAS_HISTORY', 'Products with transaction or stock history cannot be permanently deleted. Archive or deactivate this product instead.');
      await tx.productVariant.deleteMany({ where: { productId: product.id } });
      await tx.product.delete({ where: { id: product.id } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'product.deleted', module: 'catalog', referenceType: 'product', referenceId: product.publicId, reason, requestId, beforeJson: { sku: product.sku, title: product.title } } });
      const response = { id: product.publicId, deleted: true };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
