import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

export async function GET() {
  const requestId = randomUUID();
  try {
    await requireUser('catalog_settings.manage');
    const brands = await db.brand.findMany({ include: { _count: { select: { products: true } } }, orderBy: { name: 'asc' } });
    return success(brands.map((brand) => ({ id: brand.publicId, name: brand.name, status: brand.status, productCount: brand._count.products })), requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const actor = await requireUser('catalog_settings.manage');
    const parsed = z.object({ name: z.string().trim().min(1).max(120) }).strict().safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a valid brand name.');
    const brand = await db.$transaction(async (tx) => {
      const created = await tx.brand.create({ data: { name: parsed.data.name } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'catalog.brand.created', module: 'catalog', referenceType: 'brand', referenceId: created.publicId, requestId, afterJson: { name: created.name } } });
      return created;
    });
    return success({ id: brand.publicId, name: brand.name, status: brand.status }, requestId, 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'DUPLICATE_BRAND', 'A brand with this name already exists.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
