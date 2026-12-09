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
type VariantProposal = { attributes: Array<{ attributeId: string; valueIds: string[] }>; variants: Array<{ combination: string[]; sku: string }>; apply: true };
type Input = { variantChanges?: VariantProposal; version: number; title?: string; slug?: string; baseSku?: string; categoryId?: string; brandId?: string | null; description?: string | null; status?: ProductStatus; purchaseCost?: string | number | null; sellingPrice?: string | number; discountPrice?: string | number | null; seoTitle?: string | null; seoDescription?: string | null; primaryUploadId?: string | null; primaryUrl?: string | null; gallery?: Array<{ uploadId?: string | null; url?: string | null; position: number }> };
const slugify = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const money = (value: string | number | null | undefined, field: string, required = false) => { if (value == null && !required) return null; try { const parsed = toMoney(value as string | number); if (parsed.isNegative()) throw Error(); return parsed; } catch { throw new ProductCommandError(`INVALID_${field.toUpperCase()}`); } };
const json = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)) as Prisma.InputJsonValue;

type VariantChangeSummary = { created: number; removed: number; deactivated: number; kept: number };
async function applyVariantProposal(tx: Prisma.TransactionClient, product: { id: bigint; publicId: string; baseSku: string; status: ProductStatus }, proposal: VariantProposal, actorId: bigint): Promise<VariantChangeSummary> {
  const selections = proposal.attributes;
  if (proposal.apply !== true || selections.length > 12 || new Set(selections.map((item) => item.attributeId)).size !== selections.length || selections.some((item) => item.valueIds.length === 0 || new Set(item.valueIds).size !== item.valueIds.length)) throw new ProductCommandError("INVALID_VARIANT_PROPOSAL");
  const rows = await Promise.all(selections.map((selection) => tx.attribute.findUnique({ where: { publicId: selection.attributeId }, select: { id: true, publicId: true, name: true, code: true, status: true, values: { where: { publicId: { in: selection.valueIds }, status: "active" }, select: { id: true, publicId: true, value: true, skuCode: true } } } })));
  if (rows.some((row, index) => !row || row.status !== "active" || row.values.length !== selections[index].valueIds.length)) throw new ProductCommandError("ATTRIBUTE_VALUE_NOT_FOUND");
  const groups = selections.map((selection, index) => { const row = rows[index]!; return selection.valueIds.map((valueId) => { const value = row.values.find((candidate) => candidate.publicId === valueId)!; return { attributeId: row.id, attributePublicId: row.publicId, attributeName: row.name, attributeCode: row.code, valueId: value.id, valuePublicId: value.publicId, value: value.value, skuCode: value.skuCode }; }); });
  const combos: Array<Array<(typeof groups)[number][number]>> = [];
  const expand = (index: number, combo: Array<(typeof groups)[number][number]>) => { if (index === groups.length) { combos.push(combo); return; } for (const value of groups[index]) expand(index + 1, [...combo, value]); };
  if (groups.length) expand(0, []); else combos.push([]);
  if (combos.length > 500 || proposal.variants.length !== combos.length) throw new ProductCommandError("INVALID_VARIANT_PROPOSAL");
  const key = (ids: string[]) => ids.slice().sort().join("|");
  const existing = await tx.productVariant.findMany({ where: { productId: product.id }, select: { id: true, publicId: true, sku: true, combinationKey: true, status: true, _count: { select: { balances: true, movements: true, adjustmentLines: true, transferLines: true, purchaseLines: true, receivingLines: true, orderLines: true, stockReservations: true, returnLines: true } } } });
  const existingByKey = new Map(existing.map((variant) => [variant.combinationKey, variant]));
  const submittedByKey = new Map<string, string>();
  for (const item of proposal.variants) { const combinationKey = key(item.combination); if (submittedByKey.has(combinationKey)) throw new ProductCommandError("INVALID_VARIANT_PROPOSAL"); submittedByKey.set(combinationKey, item.sku.trim().toUpperCase()); }
  const proposalRows = combos.map((combo) => { const combinationKey = key(combo.map((value) => value.valuePublicId)); const current = existingByKey.get(combinationKey); const sku = submittedByKey.get(combinationKey); if (!sku || !/^[A-Z0-9][A-Z0-9._-]{0,99}$/.test(sku)) throw new ProductCommandError("INVALID_VARIANT_PROPOSAL"); if (current && current.sku !== sku) throw new ProductCommandError("KEPT_VARIANT_SKU_CHANGED"); return { combinationKey, current, sku, combo }; });
  if (submittedByKey.size !== proposalRows.length) throw new ProductCommandError("INVALID_VARIANT_PROPOSAL");
  const proposalSkus = proposalRows.map((row) => row.sku); if (new Set(proposalSkus).size !== proposalSkus.length) throw new ProductCommandError("DUPLICATE_PRODUCT_FIELD");
  const newRows = proposalRows.filter((row) => !row.current); const newSkus = newRows.map((row) => row.sku);
  const [variantConflicts, baseSkuConflicts] = await Promise.all([tx.productVariant.findMany({ where: { sku: { in: newSkus } }, select: { sku: true } }), tx.product.findMany({ where: { baseSku: { in: newSkus }, id: { not: product.id } }, select: { baseSku: true } })]);
  const allowedDefaultSku = groups.length === 0 && newRows.some((row) => row.combinationKey === "" && row.sku === product.baseSku);
  if (variantConflicts.length || baseSkuConflicts.length || (newSkus.includes(product.baseSku) && !allowedDefaultSku)) throw new ProductCommandError("DUPLICATE_PRODUCT_FIELD");
  if (product.status === "active" && proposalRows.every((row) => row.current?.status !== "active")) throw new ProductCommandError("ACTIVE_VARIANT_REQUIRED");
  const proposedKeys = new Set(proposalRows.map((row) => row.combinationKey));
  const removed = existing.filter((variant) => !proposedKeys.has(variant.combinationKey)); let removedCount = 0, deactivatedCount = 0;
  for (const variant of removed) { const hasHistory = Object.values(variant._count).some((count) => count > 0); if (hasHistory) { await tx.productVariant.update({ where: { id: variant.id }, data: { status: "inactive", version: { increment: 1 }, updatedById: actorId } }); deactivatedCount++; } else { await tx.productVariant.delete({ where: { id: variant.id } }); removedCount++; } }
  for (const row of newRows) await tx.productVariant.create({ data: { publicId: createPublicId(), productId: product.id, sku: row.sku, combinationKey: row.combinationKey, isDefault: groups.length === 0, status: "active", createdById: actorId, attributes: { create: row.combo.map((value) => ({ attributeId: value.attributeId, attributeValueId: value.valueId })) } } });
  return { created: newRows.length, removed: removedCount, deactivated: deactivatedCount, kept: proposalRows.length - newRows.length };
}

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
      if (input.variantChanges && baseSku !== undefined && baseSku !== current.baseSku) throw new ProductCommandError("VARIANT_CHANGE_BASE_SKU_CONFLICT");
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
      const variantChangeSummary = input.variantChanges ? await applyVariantProposal(tx, { id: current.id, publicId: current.publicId, baseSku: current.baseSku, status: current.status }, input.variantChanges, actor.id) : null;
      const after = await tx.product.findUnique({ where: { id: current.id }, select: { id: true, publicId: true, title: true, slug: true, baseSku: true, status: true, version: true } });
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "updated", module: "catalog", recordType: "product", recordId: current.id, beforeJson: json(current), afterJson: json({ product: after, variantChangeSummary }) } });
      const response = { product: after, ...(variantChangeSummary ? { variantChangeSummary } : {}) };
      await tx.idempotencyRecord.create({ data: { idempotencyKey, userId: actor.id, httpMethod: "PATCH", routeKey, requestHash, responseStatus: 200, responseJson: json(response), expiresAt: new Date(Date.now() + TTL) } });
      return { data: response, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new ProductCommandError("DUPLICATE_PRODUCT_FIELD");
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2003") throw new ProductCommandError("INVALID_REFERENCE");
    throw error;
  }
}
