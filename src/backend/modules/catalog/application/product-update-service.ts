import "server-only";
import { createHash } from "node:crypto";
import type { Prisma, ProductStatus } from "@/generated/prisma/client";
import { ProductCommandError } from "@/backend/modules/catalog/application/product-service";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { toMoney } from "@/backend/shared/domain/money";
import { validateExternalImageUrl } from "@/backend/modules/catalog/application/media-service";

const TTL = 48 * 60 * 60 * 1000;
type Input = { version: number; title?: string; slug?: string; baseSku?: string; categoryId?: string; brandId?: string | null; description?: string | null; status?: ProductStatus; purchaseCost?: string | number | null; sellingPrice?: string | number; discountPrice?: string | number | null; seoTitle?: string | null; seoDescription?: string | null; primaryUploadId?: string | null; primaryUrl?: string | null; gallery?: Array<{ uploadId?: string | null; url?: string | null; position: number }> };
const slugify = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const money = (value: string | number | null | undefined, field: string, required = false) => { if (value == null && !required) return null; try { const parsed = toMoney(value as string | number); if (parsed.isNegative()) throw Error(); return parsed; } catch { throw new ProductCommandError(`INVALID_${field.toUpperCase()}`); } };
const json = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)) as Prisma.InputJsonValue;

export async function patchProduct(productId: string, input: Input, actorPublicId: string, clientKey: string) {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new ProductCommandError("ACTOR_NOT_FOUND");
  const requestHash = createHash("sha256").update(canonicalJson(input)).digest("hex");
  const routeKey = `/api/v1/catalog/products/${productId}`;
  const idempotencyKey = createHash("sha256").update(`${actor.id}:PATCH:${routeKey}:${clientKey}`).digest("hex");
  const title = input.title?.trim(), baseSku = input.baseSku?.trim().toUpperCase();
  const slug = input.slug === undefined ? (title === undefined ? undefined : slugify(title)) : slugify(input.slug);
  if ((title !== undefined && (!title || title.length > 180)) || (baseSku !== undefined && (!baseSku || baseSku.length > 80)) || (slug !== undefined && (!slug || slug.length > 200))) throw new ProductCommandError("INVALID_PRODUCT");
  const purchaseCost = Object.hasOwn(input, "purchaseCost") ? money(input.purchaseCost, "purchase_cost") : undefined;
  const sellingPrice = Object.hasOwn(input, "sellingPrice") ? money(input.sellingPrice, "selling_price", true) : undefined;
  const discountPrice = Object.hasOwn(input, "discountPrice") ? money(input.discountPrice, "discount_price") : undefined;
  const primaryMedia = input.primaryUploadId ? await db.mediaFile.findUnique({ where: { publicId: input.primaryUploadId }, select: { id: true } }) : null;
  if (input.primaryUploadId && !primaryMedia) throw new ProductCommandError("MEDIA_NOT_FOUND");
  const primaryUrl = input.primaryUrl ? validateExternalImageUrl(input.primaryUrl) : input.primaryUrl;
  const gallery = input.gallery === undefined ? undefined : await Promise.all(input.gallery.map(async (image) => {
    const media = image.uploadId ? await db.mediaFile.findUnique({ where: { publicId: image.uploadId }, select: { id: true } }) : null;
    if (image.uploadId && !media) throw new ProductCommandError("MEDIA_NOT_FOUND");
    return { mediaId: media?.id ?? null, imageUrl: image.url ? validateExternalImageUrl(image.url) : null, position: image.position };
  }));
  try {
    return await db.$transaction(async (tx) => {
      const replay = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay) {
        if (replay.expiresAt > new Date()) {
          if (replay.requestHash !== requestHash) throw new ProductCommandError("IDEMPOTENCY_KEY_REUSED");
          return { data: replay.responseJson, status: replay.responseStatus, replayed: true };
        }
        await tx.idempotencyRecord.delete({ where: { idempotencyKey } });
      }
      const current = await tx.product.findUnique({ where: { publicId: productId }, select: { id: true, publicId: true, title: true, slug: true, baseSku: true, categoryId: true, brandId: true, description: true, status: true, purchaseCost: true, sellingPrice: true, discountPrice: true, seoTitle: true, seoDescription: true, primaryImageUrl: true, version: true, variants: { select: { id: true, sku: true, isDefault: true, sellingPriceOverride: true, discountPriceOverride: true } } } });
      if (!current) throw new ProductCommandError("PRODUCT_NOT_FOUND");
      if (current.version !== input.version) throw new ProductCommandError("VERSION_CONFLICT");
      const category = input.categoryId === undefined ? null : await tx.category.findUnique({ where: { publicId: input.categoryId }, select: { id: true, status: true } });
      if (input.categoryId !== undefined && (!category || category.status !== "active")) throw new ProductCommandError("CATEGORY_NOT_FOUND");
      const brand = input.brandId ? await tx.brand.findUnique({ where: { publicId: input.brandId }, select: { id: true, status: true } }) : null;
      if (input.brandId && (!brand || brand.status !== "active")) throw new ProductCommandError("BRAND_NOT_FOUND");
      const nextSelling = sellingPrice ?? current.sellingPrice;
      const nextDiscount = discountPrice === undefined ? current.discountPrice : discountPrice;
      if (nextDiscount && nextDiscount.greaterThanOrEqualTo(nextSelling)) throw new ProductCommandError("INVALID_DISCOUNT_PRICE");
      for (const variant of current.variants) {
        const effectiveSelling = variant.sellingPriceOverride ?? nextSelling;
        const effectiveDiscount = variant.discountPriceOverride ?? nextDiscount;
        if (effectiveDiscount && effectiveDiscount.greaterThanOrEqualTo(effectiveSelling)) throw new ProductCommandError("INVALID_DISCOUNT_PRICE");
      }
      if (baseSku && baseSku !== current.baseSku) {
        const [productConflict, variantConflict] = await Promise.all([
          tx.product.findFirst({ where: { id: { not: current.id }, baseSku }, select: { id: true } }),
          tx.productVariant.findFirst({ where: { sku: baseSku, OR: [{ productId: { not: current.id } }, { productId: current.id, isDefault: false }] }, select: { id: true } }),
        ]);
        if (productConflict || variantConflict) throw new ProductCommandError("DUPLICATE_PRODUCT_FIELD");
      }
      const update: Prisma.ProductUpdateManyMutationInput = { version: { increment: 1 }, updatedById: actor.id };
      if (title !== undefined) update.title = title;
      if (slug !== undefined) update.slug = slug;
      if (baseSku !== undefined) update.baseSku = baseSku;
      if (input.description !== undefined) update.description = input.description;
      if (input.status !== undefined) update.status = input.status;
      if (purchaseCost !== undefined) update.purchaseCost = purchaseCost;
      if (sellingPrice !== undefined) update.sellingPrice = sellingPrice!;
      if (discountPrice !== undefined) update.discountPrice = discountPrice;
      if (input.seoTitle !== undefined) update.seoTitle = input.seoTitle;
      if (input.seoDescription !== undefined) update.seoDescription = input.seoDescription;
      if (input.primaryUrl !== undefined) update.primaryImageUrl = primaryUrl;
      const changed = await tx.product.updateMany({ where: { id: current.id, version: input.version }, data: update });
      if (changed.count !== 1) throw new ProductCommandError("VERSION_CONFLICT");
      if (input.categoryId !== undefined) await tx.product.update({ where: { id: current.id }, data: { category: { connect: { id: category!.id } } } });
      if (input.brandId !== undefined) await tx.product.update({ where: { id: current.id }, data: { brand: brand ? { connect: { id: brand.id } } : { disconnect: true } } });
      if (input.primaryUploadId !== undefined) await tx.product.update({ where: { id: current.id }, data: { primaryMedia: primaryMedia ? { connect: { id: primaryMedia.id } } : { disconnect: true } } });
      if (baseSku && baseSku !== current.baseSku) await tx.productVariant.updateMany({ where: { productId: current.id, isDefault: true }, data: { sku: baseSku, version: { increment: 1 }, updatedById: actor.id } });
      if (gallery !== undefined) {
        await tx.productImage.deleteMany({ where: { productId: current.id } });
        if (gallery.length) await tx.productImage.createMany({ data: gallery.map((image) => ({ ...image, productId: current.id })) });
      }
      const after = await tx.product.findUnique({ where: { id: current.id }, select: { id: true, publicId: true, title: true, slug: true, baseSku: true, status: true, version: true } });
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "updated", module: "catalog", recordType: "product", recordId: current.id, beforeJson: json(current), afterJson: json(after) } });
      const response = { product: after };
      await tx.idempotencyRecord.create({ data: { idempotencyKey, userId: actor.id, httpMethod: "PATCH", routeKey, requestHash, responseStatus: 200, responseJson: json(response), expiresAt: new Date(Date.now() + TTL) } });
      return { data: response, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new ProductCommandError("DUPLICATE_PRODUCT_FIELD");
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2003") throw new ProductCommandError("INVALID_REFERENCE");
    throw error;
  }
}
