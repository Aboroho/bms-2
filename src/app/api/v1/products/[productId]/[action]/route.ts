import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ productId: string; action: string }> };
const permissions: Record<string, string> = { activate: 'products.edit', deactivate: 'products.edit', archive: 'products.archive', restore: 'products.restore' };
const schema = z.object({ version: z.number().int().positive(), confirmation: z.literal(true), reason: z.string().trim().min(5).max(500) }).strict();
const transitions: Record<string, { from: string[]; to: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED' }> = { activate: { from: ['INACTIVE'], to: 'ACTIVE' }, deactivate: { from: ['ACTIVE'], to: 'INACTIVE' }, archive: { from: ['ACTIVE', 'INACTIVE'], to: 'ARCHIVED' }, restore: { from: ['ARCHIVED'], to: 'INACTIVE' } };

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const { productId, action } = await params; const permission = permissions[action];
    if (!permission) throw new AppError(404, 'NOT_FOUND', 'Product action not found.');
    const user = await requireUser(permission); const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide the current product version, reason and confirmation.');
    const input = parsed.data; const digest = hashRequest(input); const scope = `product.action:${action}:${user.id}:${productId}`;
    const result = await db.$transaction(async (tx) => {
      const prior = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (prior && prior.expiresAt > new Date()) { if (prior.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: prior.responseJson as object, replay: true }; }
      if (prior) await tx.idempotencyRecord.delete({ where: { id: prior.id } });
      const product = await tx.product.findUnique({ where: { publicId: productId } });
      if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
      const locked = await tx.$queryRaw<Array<{ version: number; status: string }>>`SELECT version, status FROM products WHERE id = ${product.id} FOR UPDATE`;
      const current = locked[0];
      if (!current) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
      if (current.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This product changed. Reload before continuing.', undefined, { currentVersion: current.version });
      const transition = transitions[action]!;
      if (!transition.from.includes(current.status)) throw new AppError(409, 'INVALID_STATUS_TRANSITION', `Cannot ${action} a product in ${current.status.toLowerCase()} status.`);
      if (action === 'activate' && !(await tx.productVariant.count({ where: { productId: product.id, status: 'ACTIVE' } }))) throw new AppError(409, 'ACTIVE_VARIANT_REQUIRED', 'Activate at least one variant before activating the product.');
      const updated = await tx.product.update({ where: { id: product.id }, data: { status: transition.to, version: { increment: 1 } } });
      await tx.activityLog.create({ data: { actorId: user.id, action: `product.${action}`, module: 'catalog', referenceType: 'product', referenceId: product.publicId, reason: input.reason, requestId, beforeJson: { status: current.status, version: current.version }, afterJson: { status: transition.to, version: updated.version } } });
      const response = { id: updated.publicId, sku: updated.sku, status: updated.status.toLowerCase(), version: updated.version };
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && ['P2002', 'P2034'].includes(String(error.code))) return toErrorResponse(new AppError(409, 'PRODUCT_ACTION_CONFLICT', 'This product action conflicts with another change.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
