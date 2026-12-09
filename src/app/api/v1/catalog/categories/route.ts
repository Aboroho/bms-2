import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';
import { assertSameOrigin } from '@/backend/modules/access/application/session';

const schema = z.object({ name: z.string().trim().min(1).max(120), parentId: z.string().nullable().optional(), status: z.enum(['ACTIVE', 'INACTIVE']).optional() }).strict();

export async function GET() {
  const requestId = randomUUID();
  try {
    await requireUser('catalog_settings.manage');
    const rows = await db.category.findMany({ include: { parent: { select: { publicId: true } }, _count: { select: { products: true, children: true } } }, orderBy: [{ parentId: 'asc' }, { name: 'asc' }] });
    return success(rows.map((row) => ({ id: row.publicId, name: row.name, parentId: row.parent?.publicId ?? null, status: row.status, productCount: row._count.products, childCount: row._count.children })), requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const actor = await requireUser('catalog_settings.manage');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a category name and a valid parent.');
    const input = parsed.data;
    const category = await db.$transaction(async (tx) => {
      let parentId: number | null = null;
      if (input.parentId) {
        const parent = await tx.category.findUnique({ where: { publicId: input.parentId } });
        if (!parent || parent.status !== 'ACTIVE') throw new AppError(422, 'INVALID_PARENT_CATEGORY', 'Choose an active parent category.');
        parentId = parent.id;
      }
      const created = await tx.category.create({ data: { name: input.name, parentId, status: input.status ?? 'ACTIVE' } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'catalog.category.created', module: 'catalog', referenceType: 'category', referenceId: created.publicId, requestId, afterJson: { name: created.name, parentId: input.parentId ?? null } } });
      return created;
    }, { isolationLevel: 'Serializable' });
    return success({ id: category.publicId, name: category.name, status: category.status }, requestId, 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'DUPLICATE_CATEGORY', 'A category with this name already exists under that parent.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
