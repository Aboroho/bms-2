import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const statusSchema = z.enum(['active', 'inactive']).transform((value) => value.toUpperCase() as 'ACTIVE' | 'INACTIVE');

export async function GET() {
  const requestId = randomUUID();
  try {
    await requireUser('catalog_settings.manage');
    const attributes = await db.$queryRaw<Array<{ id: number; public_id: string; name: string; status: string; value_count: number; variant_count: number }>>`
      SELECT a.id, a.public_id, a.name, a.status,
        COUNT(DISTINCT v.id) AS value_count,
        COUNT(DISTINCT pva.variant_id) AS variant_count
      FROM product_attributes a
      LEFT JOIN product_attribute_values v ON v.attribute_id = a.id
      LEFT JOIN product_variant_attribute_values pva ON pva.value_id = v.id
      GROUP BY a.id, a.public_id, a.name, a.status
      ORDER BY a.name ASC`;
    const values = await db.$queryRaw<Array<{ public_id: string; attribute_id: number; value: string; sku_code: string | null; colour_hex: string | null; position: number; status: string; variant_count: number }>>`
      SELECT v.public_id, v.attribute_id, v.value, v.sku_code, v.colour_hex, v.position, v.status, COUNT(DISTINCT pva.variant_id) AS variant_count
      FROM product_attribute_values v
      LEFT JOIN product_variant_attribute_values pva ON pva.value_id = v.id
      GROUP BY v.id, v.public_id, v.attribute_id, v.value, v.sku_code, v.colour_hex, v.position, v.status
      ORDER BY v.attribute_id ASC, v.position ASC, v.value ASC`;
    return success(attributes.map((attribute) => ({ id: attribute.public_id, name: attribute.name, status: attribute.status.toLowerCase(), valueCount: Number(attribute.value_count), variantCount: Number(attribute.variant_count), values: values.filter((value) => value.attribute_id === attribute.id).map((value) => ({ id: value.public_id, value: value.value, skuCode: value.sku_code, colourHex: value.colour_hex, position: value.position, status: value.status.toLowerCase(), variantCount: Number(value.variant_count) })) })), requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('catalog_settings.manage');
    const parsed = z.object({ name: z.string().trim().min(1).max(80), status: statusSchema.optional() }).strict().safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a valid attribute name.');
    const publicId = randomUUID().replaceAll('-', '').slice(0, 30);
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO product_attributes (public_id, name, status, created_at, updated_at) VALUES (${publicId}, ${parsed.data.name}, ${parsed.data.status ?? 'ACTIVE'}, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`;
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'catalog.attribute.created', module: 'catalog', referenceType: 'attribute', referenceId: publicId, requestId, afterJson: { name: parsed.data.name } } });
    });
    return success({ id: publicId, name: parsed.data.name, status: (parsed.data.status ?? 'ACTIVE').toLowerCase(), values: [] }, requestId, 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2010') return toErrorResponse(new AppError(409, 'DUPLICATE_ATTRIBUTE', 'An attribute with this name already exists.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
