import { randomUUID } from 'node:crypto';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { success, toErrorResponse } from '@/backend/shared/http/errors';

export async function GET() {
  const requestId = randomUUID();
  try {
    await requireUser('products.view');
    const [categories, brands] = await db.$transaction([
      db.category.findMany({ where: { status: 'ACTIVE' }, include: { parent: { select: { publicId: true, name: true } } }, orderBy: [{ parentId: 'asc' }, { name: 'asc' }] }),
      db.brand.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { publicId: true, name: true } }),
    ]);
    return success({ categories: categories.map((item) => ({ id: item.publicId, name: item.name, parent: item.parent ? { id: item.parent.publicId, name: item.parent.name } : null })), brands: brands.map((item) => ({ id: item.publicId, name: item.name })) }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
