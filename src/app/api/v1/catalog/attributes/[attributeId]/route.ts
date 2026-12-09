import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ attributeId: string }> };
const statusSchema = z.enum(['active', 'inactive']).transform((value) => value.toUpperCase());

export async function PATCH(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('catalog_settings.manage');
    const parsed = z.object({ name: z.string().trim().min(1).max(80).optional(), status: statusSchema.optional() }).strict().refine((value) => Object.keys(value).length > 0).safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a valid attribute name or status.');
    const { attributeId } = await params;
    const before = await db.$queryRaw<Array<{ id: number; public_id: string; name: string; status: string }>>`SELECT id, public_id, name, status FROM product_attributes WHERE public_id = ${attributeId}`;
    if (!before[0]) throw new AppError(404, 'ATTRIBUTE_NOT_FOUND', 'Attribute not found.');
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE product_attributes SET name = COALESCE(${parsed.data.name ?? null}, name), status = COALESCE(${parsed.data.status ?? null}, status), updated_at = CURRENT_TIMESTAMP(3) WHERE id = ${before[0].id}`;
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'catalog.attribute.updated', module: 'catalog', referenceType: 'attribute', referenceId: attributeId, requestId, beforeJson: { name: before[0].name, status: before[0].status }, afterJson: { name: parsed.data.name ?? before[0].name, status: parsed.data.status ?? before[0].status } } });
    });
    return success({ id: attributeId, name: parsed.data.name ?? before[0].name, status: (parsed.data.status ?? before[0].status).toLowerCase() }, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2010') return toErrorResponse(new AppError(409, 'DUPLICATE_ATTRIBUTE', 'An attribute with this name already exists.'), requestId);
    return toErrorResponse(error, requestId);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('catalog_settings.manage'); const { attributeId } = await params;
    await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: number; public_id: string; name: string }>>`SELECT id, public_id, name FROM product_attributes WHERE public_id = ${attributeId} FOR UPDATE`;
      const attribute = rows[0]; if (!attribute) throw new AppError(404, 'ATTRIBUTE_NOT_FOUND', 'Attribute not found.');
      const usage = await tx.$queryRaw<Array<{ used: number }>>`SELECT COUNT(DISTINCT pva.variant_id) AS used FROM product_attribute_values v JOIN product_variant_attribute_values pva ON pva.value_id = v.id WHERE v.attribute_id = ${attribute.id}`;
      if (Number(usage[0]?.used ?? 0) > 0) throw new AppError(409, 'ATTRIBUTE_IN_USE', 'Attributes used by product variants cannot be deleted. Deactivate this attribute instead.');
      await tx.$executeRaw`DELETE FROM product_attribute_values WHERE attribute_id = ${attribute.id}`;
      await tx.$executeRaw`DELETE FROM product_attributes WHERE id = ${attribute.id}`;
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'catalog.attribute.deleted', module: 'catalog', referenceType: 'attribute', referenceId: attribute.public_id, requestId, beforeJson: { name: attribute.name } } });
    }, { isolationLevel: 'Serializable' });
    return success({ id: attributeId, deleted: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
