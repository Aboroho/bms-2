import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ attributeId: string; valueId: string }> };
const statusSchema = z.enum(['active', 'inactive']).transform((value) => value.toUpperCase());
const schema = z.object({ value: z.string().trim().min(1).max(80).optional(), skuCode: z.string().regex(/^[A-Z0-9]{1,20}$/).nullable().optional(), colourHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional(), position: z.number().int().nonnegative().optional(), status: statusSchema.optional() }).strict().refine((value) => Object.keys(value).length > 0);

export async function PATCH(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('catalog_settings.manage');
    const parsed = schema.safeParse(await request.json()); if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide at least one valid value field.');
    const { attributeId, valueId } = await params;
    const updated = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: number; public_id: string; attribute_id: number; value: string; sku_code: string | null; colour_hex: string | null; position: number; status: string }>>`SELECT v.id, v.public_id, v.attribute_id, v.value, v.sku_code, v.colour_hex, v.position, v.status FROM product_attribute_values v JOIN product_attributes a ON a.id = v.attribute_id WHERE v.public_id = ${valueId} AND a.public_id = ${attributeId} FOR UPDATE`;
      const current = rows[0]; if (!current) throw new AppError(404, 'ATTRIBUTE_VALUE_NOT_FOUND', 'Attribute value not found.');
      const result = await tx.$executeRaw`UPDATE product_attribute_values SET value = CASE WHEN ${parsed.data.value !== undefined} THEN ${parsed.data.value ?? null} ELSE value END, sku_code = CASE WHEN ${parsed.data.skuCode !== undefined} THEN ${parsed.data.skuCode ?? null} ELSE sku_code END, colour_hex = CASE WHEN ${parsed.data.colourHex !== undefined} THEN ${parsed.data.colourHex ?? null} ELSE colour_hex END, position = CASE WHEN ${parsed.data.position !== undefined} THEN ${parsed.data.position ?? null} ELSE position END, status = CASE WHEN ${parsed.data.status !== undefined} THEN ${parsed.data.status ?? null} ELSE status END, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ${current.id}`;
      void result;
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'catalog.attribute_value.updated', module: 'catalog', referenceType: 'attribute_value', referenceId: current.public_id, requestId, beforeJson: { value: current.value, skuCode: current.sku_code, colourHex: current.colour_hex, position: current.position, status: current.status }, afterJson: { value: parsed.data.value ?? current.value, skuCode: parsed.data.skuCode === undefined ? current.sku_code : parsed.data.skuCode, colourHex: parsed.data.colourHex === undefined ? current.colour_hex : parsed.data.colourHex, position: parsed.data.position ?? current.position, status: parsed.data.status ?? current.status } } });
      return { id: current.public_id, value: parsed.data.value ?? current.value, skuCode: parsed.data.skuCode === undefined ? current.sku_code : parsed.data.skuCode, colourHex: parsed.data.colourHex === undefined ? current.colour_hex : parsed.data.colourHex, position: parsed.data.position ?? current.position, status: parsed.data.status ?? current.status };
    }, { isolationLevel: 'Serializable' });
    return success({ ...updated, status: updated.status.toLowerCase() }, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2010') return toErrorResponse(new AppError(409, 'DUPLICATE_ATTRIBUTE_VALUE', 'The value or SKU code already exists for this attribute.'), requestId);
    return toErrorResponse(error, requestId);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('catalog_settings.manage'); const { attributeId, valueId } = await params;
    await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: number; public_id: string; value: string }>>`SELECT v.id, v.public_id, v.value FROM product_attribute_values v JOIN product_attributes a ON a.id = v.attribute_id WHERE v.public_id = ${valueId} AND a.public_id = ${attributeId} FOR UPDATE`;
      const value = rows[0]; if (!value) throw new AppError(404, 'ATTRIBUTE_VALUE_NOT_FOUND', 'Attribute value not found.');
      const usage = await tx.$queryRaw<Array<{ used: number }>>`SELECT COUNT(*) AS used FROM product_variant_attribute_values WHERE value_id = ${value.id}`;
      if (Number(usage[0]?.used ?? 0)) throw new AppError(409, 'ATTRIBUTE_VALUE_IN_USE', 'Values assigned to product variants cannot be deleted. Deactivate this value instead.');
      await tx.$executeRaw`DELETE FROM product_attribute_values WHERE id = ${value.id}`;
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'catalog.attribute_value.deleted', module: 'catalog', referenceType: 'attribute_value', referenceId: value.public_id, requestId, beforeJson: { value: value.value } } });
    }, { isolationLevel: 'Serializable' });
    return success({ id: valueId, deleted: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
