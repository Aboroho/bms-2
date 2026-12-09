import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ categoryId: string }> };
const schema = z.object({ name: z.string().trim().min(1).max(120).optional(), parentId: z.string().nullable().optional(), status: z.enum(['ACTIVE', 'INACTIVE']).optional() }).strict().refine((value) => Object.keys(value).length > 0);

export async function PATCH(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const actor = await requireUser('catalog_settings.manage');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide at least one valid category field.');
    const { categoryId } = await params;
    const updated = await db.$transaction(async (tx) => {
      const current = await tx.category.findUnique({ where: { publicId: categoryId } });
      if (!current) throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found.');
      const data: { name?: string; parentId?: number | null; status?: 'ACTIVE' | 'INACTIVE' } = {};
      if (parsed.data.name !== undefined) data.name = parsed.data.name;
      if (parsed.data.status !== undefined) data.status = parsed.data.status;
      if (parsed.data.parentId !== undefined) {
        let parentId: number | null = null;
        if (parsed.data.parentId) {
          const parent = await tx.category.findUnique({ where: { publicId: parsed.data.parentId } });
          if (!parent || parent.status !== 'ACTIVE') throw new AppError(422, 'INVALID_PARENT_CATEGORY', 'Choose an active parent category.');
          if (parent.id === current.id) throw new AppError(422, 'CATEGORY_CYCLE', 'A category cannot be its own parent.');
          parentId = parent.id;
          const descendants = new Set<number>(); let frontier = [current.id];
          while (frontier.length) {
            const children = await tx.category.findMany({ where: { parentId: { in: frontier } }, select: { id: true } });
            frontier = children.map((child) => child.id);
            for (const child of children) descendants.add(child.id);
          }
          if (descendants.has(parent.id)) throw new AppError(422, 'CATEGORY_CYCLE', 'A category cannot be moved beneath one of its descendants.');
        }
        data.parentId = parentId;
      }
      const changed = await tx.category.update({ where: { id: current.id }, data });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'catalog.category.updated', module: 'catalog', referenceType: 'category', referenceId: changed.publicId, requestId, beforeJson: { name: current.name, parentId: current.parentId, status: current.status }, afterJson: { name: changed.name, parentId: changed.parentId, status: changed.status } } });
      return changed;
    }, { isolationLevel: 'Serializable' });
    return success({ id: updated.publicId, name: updated.name, status: updated.status }, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'DUPLICATE_CATEGORY', 'A category with this name already exists under that parent.'), requestId);
    return toErrorResponse(error, requestId);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const actor = await requireUser('catalog_settings.manage');
    const { categoryId } = await params;
    await db.$transaction(async (tx) => {
      const category = await tx.category.findUnique({ where: { publicId: categoryId }, include: { _count: { select: { products: true, children: true } } } });
      if (!category) throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found.');
      if (category._count.products || category._count.children) throw new AppError(409, 'CATEGORY_IN_USE', 'Categories with products or child categories cannot be deleted. Deactivate this category instead.');
      await tx.category.delete({ where: { id: category.id } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'catalog.category.deleted', module: 'catalog', referenceType: 'category', referenceId: category.publicId, requestId, beforeJson: { name: category.name } } });
    }, { isolationLevel: 'Serializable' });
    return success({ id: categoryId, deleted: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
