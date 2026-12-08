import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";

const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;
type Status = "active" | "inactive";
export class CategoryCommandError extends Error {
  constructor(readonly reason: "ACTOR_UNAVAILABLE" | "CATEGORY_NOT_FOUND" | "PARENT_NOT_FOUND" | "CATEGORY_CYCLE" | "VERSION_CONFLICT" | "SLUG_CONFLICT" | "IDEMPOTENCY_REUSED" | "CATEGORY_IN_USE" | "CONCURRENT_REQUEST") {
    super(reason); this.name = "CategoryCommandError";
  }
}
function slugify(value: string): string { return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 140) || "category"; }
function makeKey(actorId: bigint, routeKey: string, clientKey: string) { return createHash("sha256").update(`${actorId}:${routeKey}:${clientKey}`).digest("hex"); }
function replay(record: { requestHash: string; responseJson: Prisma.JsonValue; responseStatus: number; expiresAt: Date }, hash: string) {
  if (record.expiresAt <= new Date()) return null;
  if (record.requestHash !== hash) throw new CategoryCommandError("IDEMPOTENCY_REUSED");
  return { data: record.responseJson, status: record.responseStatus, replayed: true };
}

export async function listCategoryTree() {
  const rows = await getDatabase().category.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, publicId: true, name: true, status: true, parentId: true, sortOrder: true, version: true, _count: { select: { products: true, children: true } } },
  });
  const nodes = new Map(rows.map((row) => [row.id, {
    id: row.publicId, name: row.name, status: row.status, parentId: null as string | null, sortOrder: row.sortOrder,
    version: row.version, productCount: row._count.products, childCount: row._count.children, children: [] as Array<Record<string, unknown>>,
  }]));
  const roots: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    const node = nodes.get(row.id)!;
    if (row.parentId === null) roots.push(node);
    else {
      const parent = nodes.get(row.parentId);
      if (parent) { node.parentId = parent.id as string; parent.children.push(node); }
      else roots.push(node);
    }
  }
  return roots;
}

export async function createCategory(input: { name: string; parentId: string | null; status: Status }, actorPublicId: string, clientKey: string) {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new CategoryCommandError("ACTOR_UNAVAILABLE");
  const routeKey = "POST:/api/v1/catalog/categories"; const key = makeKey(actor.id, routeKey, clientKey);
  const hash = createHash("sha256").update(canonicalJson(input)).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) { const prior = replay(existing, hash); if (prior) return prior; }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date(); const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) { const prior = replay(stored, hash); if (prior) return prior; await tx.idempotencyRecord.delete({ where: { id: stored.id } }); }
      const parent = input.parentId ? await tx.category.findUnique({ where: { publicId: input.parentId }, select: { id: true } }) : null;
      if (input.parentId && !parent) throw new CategoryCommandError("PARENT_NOT_FOUND");
      const publicId = createPublicId(); let slug = slugify(input.name);
      if (await tx.category.findUnique({ where: { slug }, select: { id: true } })) slug = `${slug.slice(0, 130)}-${publicId.slice(-8).toLowerCase()}`;
      const created = await tx.category.create({ data: { publicId, name: input.name, slug, parentId: parent?.id ?? null, status: input.status, createdById: actor.id }, select: { id: true, publicId: true, name: true, parentId: true, status: true, sortOrder: true, version: true } });
      const dto = { id: created.publicId, name: created.name, parentId: input.parentId, status: created.status, sortOrder: created.sortOrder, version: created.version, productCount: 0, childCount: 0, children: [] };
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "created", module: "catalog", recordType: "category", recordId: created.id, afterJson: dto as unknown as Prisma.InputJsonValue } });
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "POST", routeKey, requestHash: hash, responseStatus: 201, responseJson: dto as unknown as Prisma.InputJsonValue, expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS) } });
      return { data: { category: dto }, status: 201, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUnique(error)) { const result = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } }); if (result) { const prior = replay(result, hash); if (prior) return prior; } throw new CategoryCommandError("SLUG_CONFLICT"); }
    throw error;
  }
}

export async function updateCategory(categoryPublicId: string, input: { version: number; name: string; parentId: string | null; status: Status }, actorPublicId: string, clientKey: string) {
  const db = getDatabase(); const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new CategoryCommandError("ACTOR_UNAVAILABLE");
  const routeKey = `PATCH:/api/v1/catalog/categories/${categoryPublicId}`; const key = makeKey(actor.id, routeKey, clientKey);
  const hash = createHash("sha256").update(canonicalJson({ categoryPublicId, input })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) { const prior = replay(existing, hash); if (prior) return prior; }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date(); const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) { const prior = replay(stored, hash); if (prior) return prior; await tx.idempotencyRecord.delete({ where: { id: stored.id } }); }
      const current = await tx.category.findUnique({ where: { publicId: categoryPublicId }, select: { id: true, publicId: true, name: true, slug: true, parentId: true, status: true, sortOrder: true, version: true, _count: { select: { products: true, children: true } } } });
      if (!current) throw new CategoryCommandError("CATEGORY_NOT_FOUND");
      if (current.version !== input.version) throw new CategoryCommandError("VERSION_CONFLICT");
      let parentId: bigint | null = null;
      if (input.parentId) {
        const parent = await tx.category.findUnique({ where: { publicId: input.parentId }, select: { id: true, publicId: true, parentId: true } });
        if (!parent) throw new CategoryCommandError("PARENT_NOT_FOUND");
        if (parent.id === current.id) throw new CategoryCommandError("CATEGORY_CYCLE");
        let ancestorId: bigint | null = parent.id; const visited = new Set<string>();
        while (ancestorId !== null) {
          const ancestor: { id: bigint; publicId: string; parentId: bigint | null } | null = await tx.category.findUnique({ where: { id: ancestorId }, select: { id: true, publicId: true, parentId: true } });
          if (!ancestor || visited.has(ancestor.publicId)) break;
          if (ancestor.id === current.id) throw new CategoryCommandError("CATEGORY_CYCLE");
          visited.add(ancestor.publicId); ancestorId = ancestor.parentId;
        }
        parentId = parent.id;
      }
      let slug = current.slug;
      if (input.name !== current.name) {
        slug = slugify(input.name);
        if (await tx.category.findFirst({ where: { slug, id: { not: current.id } }, select: { id: true } })) slug = `${slug.slice(0, 130)}-${current.publicId.slice(-8).toLowerCase()}`;
      }
      const changed = await tx.category.updateMany({ where: { id: current.id, version: input.version }, data: { name: input.name, slug, parentId, status: input.status, updatedById: actor.id, version: { increment: 1 } } });
      if (changed.count !== 1) throw new CategoryCommandError("VERSION_CONFLICT");
      const dto = { id: current.publicId, name: input.name, parentId: input.parentId, status: input.status, sortOrder: current.sortOrder, version: input.version + 1, productCount: current._count.products, childCount: current._count.children };
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "updated", module: "catalog", recordType: "category", recordId: current.id, beforeJson: { name: current.name, parentId: current.parentId, status: current.status, version: current.version } as unknown as Prisma.InputJsonValue, afterJson: dto as unknown as Prisma.InputJsonValue } });
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "PATCH", routeKey, requestHash: hash, responseStatus: 200, responseJson: dto as unknown as Prisma.InputJsonValue, expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS) } });
      return { data: { category: dto }, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUnique(error)) { const result = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } }); if (result) { const prior = replay(result, hash); if (prior) return prior; } throw new CategoryCommandError("SLUG_CONFLICT"); }
    throw error;
  }
}

export async function deleteCategory(categoryPublicId: string, actorPublicId: string, clientKey: string) {
  const db = getDatabase(); const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new CategoryCommandError("ACTOR_UNAVAILABLE");
  const routeKey = `DELETE:/api/v1/catalog/categories/${categoryPublicId}`; const key = makeKey(actor.id, routeKey, clientKey);
  const hash = createHash("sha256").update(canonicalJson({ categoryPublicId })).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
  if (existing) { const prior = replay(existing, hash); if (prior) return prior; }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date(); const stored = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey: key } });
      if (stored) { const prior = replay(stored, hash); if (prior) return prior; await tx.idempotencyRecord.delete({ where: { id: stored.id } }); }
      const current = await tx.category.findUnique({ where: { publicId: categoryPublicId }, select: { id: true, publicId: true, name: true, parentId: true, status: true, _count: { select: { products: true, children: true } } } });
      if (!current) throw new CategoryCommandError("CATEGORY_NOT_FOUND");
      if (current._count.products > 0 || current._count.children > 0) throw new CategoryCommandError("CATEGORY_IN_USE");
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "deleted", module: "catalog", recordType: "category", recordId: current.id, beforeJson: { id: current.publicId, name: current.name, parentId: current.parentId, status: current.status } as unknown as Prisma.InputJsonValue } });
      await tx.category.delete({ where: { id: current.id } });
      const result = { deleted: true, id: current.publicId };
      await tx.idempotencyRecord.create({ data: { idempotencyKey: key, userId: actor.id, httpMethod: "DELETE", routeKey, requestHash: hash, responseStatus: 200, responseJson: result as unknown as Prisma.InputJsonValue, expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS) } });
      return { data: result, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isForeignKey(error)) throw new CategoryCommandError("CATEGORY_IN_USE");
    if (isUnique(error)) { const result = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: key } }); if (result) { const prior = replay(result, hash); if (prior) return prior; } throw new CategoryCommandError("CONCURRENT_REQUEST"); }
    throw error;
  }
}
function isForeignKey(error: unknown): boolean { return typeof error === "object" && error !== null && "code" in error && error.code === "P2003"; }
function isUnique(error: unknown): boolean { return typeof error === "object" && error !== null && "code" in error && error.code === "P2002"; }
