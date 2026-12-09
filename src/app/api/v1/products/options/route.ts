import { randomUUID } from 'node:crypto';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { success, toErrorResponse } from '@/backend/shared/http/errors';

export async function GET() {
  const requestId = randomUUID();
  try {
    await requireUser('products.view');
    const [categories, brands, attributeRows] = await Promise.all([
      db.category.findMany({ where: { status: 'ACTIVE' }, include: { parent: { select: { publicId: true, name: true } } }, orderBy: [{ parentId: 'asc' }, { name: 'asc' }] }),
      db.brand.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { publicId: true, name: true } }),
      db.$queryRaw<Array<{ id: string; name: string; valueId: string | null; value: string | null; skuCode: string | null; colourHex: string | null; position: number | null }>>`SELECT a.public_id AS id, a.name, v.public_id AS valueId, v.value, v.sku_code AS skuCode, v.colour_hex AS colourHex, v.position FROM product_attributes a LEFT JOIN product_attribute_values v ON v.attribute_id = a.id AND v.status = 'ACTIVE' WHERE a.status = 'ACTIVE' ORDER BY a.name ASC, v.position ASC, v.value ASC`,
    ]);
    const grouped = new Map<string, { id: string; name: string; values: { id: string; value: string; skuCode: string | null; colourHex: string | null }[] }>();
    for (const row of attributeRows) { const attribute = grouped.get(row.id) ?? { id: row.id, name: row.name, values: [] }; if (row.valueId && row.value !== null) attribute.values.push({ id: row.valueId, value: row.value, skuCode: row.skuCode, colourHex: row.colourHex }); grouped.set(row.id, attribute); }
    return success({ categories: categories.map((item) => ({ id: item.publicId, name: item.name, parent: item.parent ? { id: item.parent.publicId, name: item.parent.name } : null })), brands: brands.map((item) => ({ id: item.publicId, name: item.name })), attributes: [...grouped.values()] }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
