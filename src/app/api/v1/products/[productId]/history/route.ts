import { randomUUID } from 'node:crypto';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ productId: string }> };
export async function GET(_request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    await requireUser('products.view'); const { productId } = await params;
    const product = await db.product.findUnique({ where: { publicId: productId }, select: { id: true, publicId: true, variants: { select: { publicId: true } } } });
    if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
    const references = [product.publicId, ...product.variants.map((variant) => variant.publicId)];
    const history = await db.activityLog.findMany({ where: { referenceType: { in: ['product', 'variant'] }, referenceId: { in: references } }, include: { actor: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 200 });
    return success({ items: history.map((entry) => ({ id: entry.id, action: entry.action, reason: entry.reason, actor: entry.actor?.name ?? 'System', before: entry.beforeJson, after: entry.afterJson, createdAt: entry.createdAt.toISOString() })) }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
