import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ brandId: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const actor = await requireUser('catalog_settings.manage');
    const parsed = z.object({ name: z.string().trim().min(1).max(120).optional(), status: z.enum(['ACTIVE', 'INACTIVE']).optional() }).strict().refine((value) => Object.keys(value).length > 0).safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a valid brand name or status.');
    const { brandId } = await params;
    const brand = await db.$transaction(async (tx) => {
      const current = await tx.brand.findUnique({ where: { publicId: brandId } });
      if (!current) throw new AppError(404, 'BRAND_NOT_FOUND', 'Brand not found.');
      const updated = await tx.brand.update({ where: { id: current.id }, data: parsed.data });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'catalog.brand.updated', module: 'catalog', referenceType: 'brand', referenceId: updated.publicId, requestId, beforeJson: { name: current.name, status: current.status }, afterJson: { name: updated.name, status: updated.status } } });
      return updated;
    });
    return success({ id: brand.publicId, name: brand.name, status: brand.status }, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'DUPLICATE_BRAND', 'A brand with this name already exists.'), requestId);
    return toErrorResponse(error, requestId);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const actor = await requireUser('catalog_settings.manage');
    const { brandId } = await params;
    await db.$transaction(async (tx) => {
      const brand = await tx.brand.findUnique({ where: { publicId: brandId }, include: { _count: { select: { products: true } } } });
      if (!brand) throw new AppError(404, 'BRAND_NOT_FOUND', 'Brand not found.');
      if (brand._count.products) throw new AppError(409, 'BRAND_IN_USE', 'Brands assigned to products cannot be deleted. Deactivate this brand instead.');
      await tx.brand.delete({ where: { id: brand.id } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'catalog.brand.deleted', module: 'catalog', referenceType: 'brand', referenceId: brand.publicId, requestId, beforeJson: { name: brand.name } } });
    });
    return success({ id: brandId, deleted: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
