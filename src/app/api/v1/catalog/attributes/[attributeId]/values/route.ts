import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ attributeId: string }> };
const statusSchema = z.enum(['active', 'inactive']).transform((value) => value.toUpperCase());
const sku = z.string().regex(/^[A-Z0-9]{1,20}$/).nullable().optional();
const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional();

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('catalog_settings.manage'); const { attributeId } = await params;
    const parsed = z.object({ value: z.string().trim().min(1).max(80), skuCode: sku, colourHex: hex, position: z.number().int().nonnegative().default(0), status: statusSchema.optional() }).strict().safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a valid attribute value, SKU code, colour, position and status.');
    const publicId = randomUUID().replaceAll('-', '').slice(0, 30);
    await db.$transaction(async (tx) => {
      const attributes = await tx.$queryRaw<Array<{ id: number; status: string }>>`SELECT id, status FROM product_attributes WHERE public_id = ${attributeId} FOR UPDATE`;
      if (!attributes[0]) throw new AppError(404, 'ATTRIBUTE_NOT_FOUND', 'Attribute not found.');
      if (attributes[0].status !== 'ACTIVE') throw new AppError(409, 'ATTRIBUTE_INACTIVE', 'Values cannot be added to an inactive attribute.');
      await tx.$executeRaw`INSERT INTO product_attribute_values (public_id, attribute_id, value, sku_code, colour_hex, position, status, created_at, updated_at) VALUES (${publicId}, ${attributes[0].id}, ${parsed.data.value}, ${parsed.data.skuCode ?? null}, ${parsed.data.colourHex ?? null}, ${parsed.data.position}, ${parsed.data.status ?? 'ACTIVE'}, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`;
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'catalog.attribute_value.created', module: 'catalog', referenceType: 'attribute_value', referenceId: publicId, requestId, afterJson: { attributeId, value: parsed.data.value, skuCode: parsed.data.skuCode ?? null } } });
    }, { isolationLevel: 'Serializable' });
    return success({ id: publicId, value: parsed.data.value, skuCode: parsed.data.skuCode ?? null, colourHex: parsed.data.colourHex ?? null, position: parsed.data.position, status: (parsed.data.status ?? 'ACTIVE').toLowerCase() }, requestId, 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2010') return toErrorResponse(new AppError(409, 'DUPLICATE_ATTRIBUTE_VALUE', 'The value or SKU code already exists for this attribute.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
