import { createHash } from "node:crypto";
import type { Prisma, ProductStatus } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { toMoney } from "@/backend/shared/domain/money";

import "server-only";

const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;
export class ProductCommandError extends Error {
  constructor(readonly reason: string) { super(reason); this.name = "ProductCommandError"; }
}

type ProductInput = {
  title: string; slug?: string; baseSku: string; categoryId: string; brandId: string | null;
  description: string | null; status: ProductStatus; purchaseCost?: string | number | null;
  sellingPrice: string | number; discountPrice?: string | number | null;
  seoTitle?: string | null; seoDescription?: string | null; primaryUploadId?: string | null; primaryUrl?: string | null;
  gallery?: Array<{ uploadId?: string | null; url?: string | null; position: number }>;
  attributes: Array<{ attributeId: string; valueIds: string[] }>;
  variants: Array<{ combination: string[]; sku: string; purchaseCostOverride?: string | number | null; sellingPriceOverride?: string | number | null; discountPriceOverride?: string | number | null; lowStockThreshold?: number | null; status: ProductStatus }>;
};

const selectProduct = {
  id: true, publicId: true, title: true, slug: true, baseSku: true, description: true, status: true,
  seoTitle: true, seoDescription: true, primaryImageUrl: true, primaryMedia: { select: { publicId: true } }, purchaseCost: true, sellingPrice: true,
  discountPrice: true, version: true, category: { select: { publicId: true, name: true } },
  brand: { select: { publicId: true, name: true } },
  images: { orderBy: { position: "asc" as const }, select: { imageUrl: true, position: true, media: { select: { publicId: true } } } },
  variants: { orderBy: { id: "asc" as const }, select: { publicId: true, sku: true, isDefault: true, purchaseCostOverride: true, sellingPriceOverride: true, discountPriceOverride: true, averageCost: true, lowStockThreshold: true, status: true, version: true, attributes: { select: { attribute: { select: { publicId: true, name: true } }, attributeValue: { select: { publicId: true, value: true, skuCode: true, colourHex: true } } } } } },
} satisfies Prisma.ProductSelect;

function safeJson(value: unknown): Prisma.InputJsonValue { return JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)) as Prisma.InputJsonValue; }
function requestHash(input: unknown) { return createHash("sha256").update(canonicalJson(input)).digest("hex"); }
function ensureMoney(value: string | number | null | undefined, field: string, required = false) {
  if (value == null && !required) return null;
  try { const amount = toMoney(value as string | number); if (amount.isNegative()) throw new Error(); return amount; }
  catch { throw new ProductCommandError(`INVALID_${field.toUpperCase()}`); }
}
function normalizeSlug(value: string) { return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
function uniqueConflict(error: unknown) { return typeof error === "object" && error !== null && "code" in error && error.code === "P2002"; }
function foreignKeyConflict(error: unknown) { return typeof error === "object" && error !== null && "code" in error && error.code === "P2003"; }

async function actorRecord(actorPublicId: string) {
  const db = getDatabase(); const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new ProductCommandError("ACTOR_NOT_FOUND"); return actor;
}

export async function listProducts(input: { search?: string; status?: ProductStatus; categoryId?: string; brandId?: string; hasDiscountPrice?: boolean; page: number; perPage: number }) {
  const db = getDatabase(); const where: Prisma.ProductWhereInput = { ...(input.status ? { status: input.status } : {}), ...(input.categoryId ? { category: { publicId: input.categoryId } } : {}), ...(input.brandId ? { brand: { publicId: input.brandId } } : {}), ...(input.hasDiscountPrice === undefined ? {} : { discountPrice: input.hasDiscountPrice ? { not: null } : null }) };
  if (input.search?.trim()) { const search = input.search.trim(); where.OR = [{ title: { contains: search } }, { baseSku: { contains: search } }, { variants: { some: { sku: { contains: search } } } }]; }
  const [rows, total] = await db.$transaction([db.product.findMany({ where, select: selectProduct, orderBy: [{ title: "asc" }, { id: "asc" }], skip: (input.page - 1) * input.perPage, take: input.perPage }), db.product.count({ where })]);
  return { data: rows.map((row) => presentProduct(row)), meta: { page: input.page, perPage: input.perPage, total, totalPages: Math.ceil(total / input.perPage) } };
}

function presentProduct(row: Prisma.ProductGetPayload<{ select: typeof selectProduct }>) {
  const product = { ...row };
  delete (product as { id?: bigint }).id;
  const { primaryImageUrl, ...fields } = product;
  return { ...fields, image: row.primaryMedia ?? row.images.find((image) => image.position === 0)?.media ?? null, primaryImageUrl, variants: row.variants.map(({ attributes, ...variant }) => ({ ...variant, combination: attributes.map((entry) => ({ attributeId: entry.attribute.publicId, attribute: entry.attribute.name, valueId: entry.attributeValue.publicId, value: entry.attributeValue.value, skuCode: entry.attributeValue.skuCode, colourHex: entry.attributeValue.colourHex })) })) };
}

export async function getProduct(productPublicId: string) {
  const product = await getDatabase().product.findUnique({ where: { publicId: productPublicId }, select: selectProduct });
  if (!product) throw new ProductCommandError("PRODUCT_NOT_FOUND"); return { data: presentProduct(product) };
}

export async function getVariant(variantPublicId: string) {
  const variant = await getDatabase().productVariant.findUnique({ where: { publicId: variantPublicId }, select: { publicId: true, sku: true, isDefault: true, purchaseCostOverride: true, sellingPriceOverride: true, discountPriceOverride: true, averageCost: true, lowStockThreshold: true, status: true, version: true, imageUrl: true, imageMedia: { select: { publicId: true, storagePath: true } }, product: { select: { publicId: true, title: true, baseSku: true, sellingPrice: true, discountPrice: true } }, attributes: { select: { attribute: { select: { publicId: true, name: true } }, attributeValue: { select: { publicId: true, value: true, skuCode: true, colourHex: true } } } } } });
  if (!variant) throw new ProductCommandError("VARIANT_NOT_FOUND");
  const { attributes, ...fields } = variant;
  return { data: { ...fields, combination: attributes.map((entry) => ({ attributeId: entry.attribute.publicId, attribute: entry.attribute.name, valueId: entry.attributeValue.publicId, value: entry.attributeValue.value, skuCode: entry.attributeValue.skuCode, colourHex: entry.attributeValue.colourHex })) } };
}

export async function createProduct(input: ProductInput, actorPublicId: string, clientKey: string) {
  const db = getDatabase(), actor = await actorRecord(actorPublicId); const hash = requestHash(input); const key = createHash("sha256").update(`${actor.id}:/api/v1/catalog/products:${clientKey}`).digest("hex");
  const title = input.title.trim(), baseSku = input.baseSku.trim().toUpperCase(); const slug = normalizeSlug(input.slug || input.title);
  if (!title || title.length > 180 || !baseSku || baseSku.length > 80 || !slug || slug.length > 200) throw new ProductCommandError("INVALID_PRODUCT");
  const sellingPrice = ensureMoney(input.sellingPrice, "selling_price", true)!; const purchaseCost = ensureMoney(input.purchaseCost, "purchase_cost"); const discountPrice = ensureMoney(input.discountPrice, "discount_price");
  if (discountPrice && discountPrice.greaterThanOrEqualTo(sellingPrice)) throw new ProductCommandError("INVALID_DISCOUNT_PRICE");
  if (input.variants.length > 500) throw new ProductCommandError("TOO_MANY_VARIANTS");
  if (input.attributes.length > 10 || input.attributes.some((attribute) => !attribute.valueIds.length)) throw new ProductCommandError("INVALID_ATTRIBUTES");
  if (new Set(input.attributes.map((item) => item.attributeId)).size !== input.attributes.length) throw new ProductCommandError("DUPLICATE_ATTRIBUTE");
  const variantInput = input.variants.length ? input.variants : input.attributes.length ? [] : [{ combination: [], sku: baseSku, status: input.status, lowStockThreshold: null }];
  const combinations = new Set<string>(); const skuSet = new Set<string>();
  for (const variant of variantInput) {
    const values = [...variant.combination].sort(); const combo = values.join("|"); const sku = variant.sku.trim().toUpperCase();
    if (values.length !== input.attributes.length || new Set(values).size !== values.length || combinations.has(combo) || !sku || skuSet.has(sku)) throw new ProductCommandError("INVALID_VARIANTS");
    combinations.add(combo); skuSet.add(sku);
    const effectiveSelling = ensureMoney(variant.sellingPriceOverride, "selling_price_override") ?? sellingPrice;
    const effectiveDiscount = ensureMoney(variant.discountPriceOverride, "discount_price_override") ?? discountPrice;
    ensureMoney(variant.purchaseCostOverride, "purchase_cost_override");
    if (effectiveDiscount && effectiveDiscount.greaterThanOrEqualTo(effectiveSelling)) throw new ProductCommandError("INVALID_DISCOUNT_PRICE");
  }
  if (variantInput.length && !variantInput.some((variant) => variant.status === "active")) throw new ProductCommandError("ACTIVE_VARIANT_REQUIRED");
  const keyValues = input.attributes.map((attribute) => attribute.valueIds.length);
  const cartesianCount = keyValues.reduce((count, length) => count * length, 1);
  if (cartesianCount > 500 || (input.attributes.length && variantInput.length !== cartesianCount)) throw new ProductCommandError("INVALID_VARIANT_COUNT");
  const primaryImageId = input.primaryUploadId ? await db.mediaFile.findUnique({ where: { publicId: input.primaryUploadId }, select: { id: true } }) : null;
  if (input.primaryUploadId && !primaryImageId) throw new ProductCommandError("MEDIA_NOT_FOUND");
  const gallery = await Promise.all((input.gallery ?? []).map(async (image) => {
    const media = image.uploadId ? await db.mediaFile.findUnique({ where: { publicId: image.uploadId }, select: { id: true } }) : null;
    if (image.uploadId && !media) throw new ProductCommandError("MEDIA_NOT_FOUND"); return { mediaId: media?.id ?? null, imageUrl: image.url ?? null, position: image.position };
  }));
  try {
    const result = await db.$transaction(async (tx) => {
      const replay = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (replay) { if (replay.requestHash !== hash) throw new ProductCommandError("IDEMPOTENCY_KEY_REUSED"); return { data: replay.responseJson, status: replay.responseStatus, replayed: true }; }
      const category = await tx.category.findUnique({ where: { publicId: input.categoryId }, select: { id: true, status: true } });
      if (!category || category.status !== "active") throw new ProductCommandError("CATEGORY_NOT_FOUND");
      const brand = input.brandId ? await tx.brand.findUnique({ where: { publicId: input.brandId }, select: { id: true, status: true } }) : null;
      if (input.brandId && (!brand || brand.status !== "active")) throw new ProductCommandError("BRAND_NOT_FOUND");
      const attributeMap = new Map<string, { id: bigint; values: Map<string, { id: bigint; skuCode: string | null }> }>();
      for (const selected of input.attributes) {
        const attribute = await tx.attribute.findUnique({ where: { publicId: selected.attributeId }, select: { id: true, status: true, values: { where: { publicId: { in: selected.valueIds }, status: "active" }, select: { id: true, publicId: true, skuCode: true } } } });
        if (!attribute || attribute.status !== "active" || attribute.values.length !== selected.valueIds.length) throw new ProductCommandError("ATTRIBUTE_VALUE_NOT_FOUND");
        attributeMap.set(selected.attributeId, { id: attribute.id, values: new Map(attribute.values.map((value) => [value.publicId, { id: value.id, skuCode: value.skuCode }])) });
      }
      if (input.attributes.length) {
        const generated = new Set<string>(); const combine = (index: number, ids: string[]) => { if (index === input.attributes.length) { generated.add(ids.slice().sort().join("|")); return; } for (const id of input.attributes[index].valueIds) combine(index + 1, [...ids, id]); }; combine(0, []);
        if (generated.size !== combinations.size || [...generated].some((combo) => !combinations.has(combo))) throw new ProductCommandError("INVALID_VARIANTS");
      }
      const product = await tx.product.create({ data: { publicId: createPublicId(), title, slug, baseSku, categoryId: category.id, brandId: brand?.id ?? null, description: input.description, status: input.status, seoTitle: input.seoTitle ?? null, seoDescription: input.seoDescription ?? null, primaryMediaId: primaryImageId?.id ?? null, primaryImageUrl: input.primaryUrl ?? null, purchaseCost, sellingPrice, discountPrice, createdById: actor.id, variants: { create: variantInput.map((variant) => {
        const variantSku = variant.sku.trim().toUpperCase(); const valueIds = [...variant.combination].sort();
        return { publicId: createPublicId(), sku: variantSku, combinationKey: valueIds.join("|"), isDefault: input.attributes.length === 0, purchaseCostOverride: ensureMoney(variant.purchaseCostOverride, "purchase_cost_override"), sellingPriceOverride: ensureMoney(variant.sellingPriceOverride, "selling_price_override"), discountPriceOverride: ensureMoney(variant.discountPriceOverride, "discount_price_override"), lowStockThreshold: variant.lowStockThreshold ?? null, status: variant.status, createdById: actor.id, attributes: { create: input.attributes.map((attribute) => { const attr = attributeMap.get(attribute.attributeId)!; const selectedValue = attribute.valueIds.find((id) => valueIds.includes(id))!; return { attributeId: attr.id, attributeValueId: attr.values.get(selectedValue)!.id }; }) } };
      }) }, images: { create: gallery } }, select: selectProduct });
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "created", module: "catalog", recordType: "product", recordId: product.id, afterJson: safeJson(presentProduct(product)) } });
      const data = presentProduct(product); await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "POST", routeKey: "/api/v1/catalog/products", requestHash: hash, responseStatus: 201, responseJson: safeJson(data), expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS) } });
      return { data, status: 201, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 }); return result;
  } catch (error) { if (uniqueConflict(error)) throw new ProductCommandError("DUPLICATE_PRODUCT_FIELD"); if (foreignKeyConflict(error)) throw new ProductCommandError("INVALID_REFERENCE"); throw error; }
}
