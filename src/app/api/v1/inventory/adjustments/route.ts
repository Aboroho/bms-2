import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { assertAdjustment } from '@/backend/modules/inventory/domain/stock';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const schema = z.object({ storeId: z.string().min(1), variantId: z.string().min(1), bucket: z.enum(['ON_HAND', 'DAMAGED']), delta: z.number().int().min(-100000).max(100000).refine((value) => value !== 0), reason: z.string().trim().min(5).max(500), override: z.boolean().default(false) }).strict();

export async function POST(request: Request) {
  const requestId = randomUUID();
  let retryScope: string | null = null;
  let retryKey: string | null = null;
  let retryHash: string | null = null;
  try {
    assertSameOrigin(request);
    const user = await requireUser('inventory.adjust');
    const idempotencyKey = request.headers.get('idempotency-key');
    if (!idempotencyKey || idempotencyKey.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the adjustment details.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data;
    if (input.override && !user.permissions.includes('inventory.override')) throw new AppError(403, 'FORBIDDEN', 'You do not have permission to override stock validation.');
    const digest = hashRequest(input);
    retryScope = `inventory.adjust:${user.id}`; retryKey = idempotencyKey; retryHash = digest;
    const result = await db.$transaction(async (tx) => {
      const scope = `inventory.adjust:${user.id}`;
      const existing = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key: idempotencyKey } } });
      if (existing && existing.expiresAt > new Date()) {
        if (existing.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This idempotency key was already used with a different request.');
        return { data: existing.responseJson as object, replayed: true };
      }
      if (existing) await tx.idempotencyRecord.delete({ where: { id: existing.id } });
      const [store, variant] = await Promise.all([
        tx.store.findUnique({ where: { publicId: input.storeId } }),
        tx.productVariant.findUnique({ where: { publicId: input.variantId }, select: { id: true, publicId: true, sku: true, title: true } }),
      ]);
      if (!store || store.status !== 'ACTIVE') throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found.');
      if (!user.isAdministrator && !user.assignedStores.some((assigned) => assigned.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You are not assigned to this store.');
      if (!variant) throw new AppError(404, 'VARIANT_NOT_FOUND', 'Product variant not found.');
      await tx.inventoryBalance.upsert({ where: { storeId_variantId: { storeId: store.id, variantId: variant.id } }, update: {}, create: { storeId: store.id, variantId: variant.id } });
      const locked = await tx.$queryRaw<Array<{ on_hand: number; reserved: number; damaged: number }>>`SELECT on_hand, reserved, damaged FROM inventory_balances WHERE store_id = ${store.id} AND variant_id = ${variant.id} FOR UPDATE`;
      const balance = locked[0];
      if (!balance) throw new AppError(500, 'STOCK_BALANCE_MISSING', 'The stock balance could not be locked.');
      assertAdjustment({ bucket: input.bucket, delta: input.delta, onHand: balance.on_hand, reserved: balance.reserved, damaged: balance.damaged, override: input.override });
      const updated = await tx.inventoryBalance.update({ where: { storeId_variantId: { storeId: store.id, variantId: variant.id } }, data: { ...(input.bucket === 'ON_HAND' ? { onHand: { increment: input.delta } } : { damaged: { increment: input.delta } }), version: { increment: 1 } } });
      const movementType = input.bucket === 'DAMAGED' ? 'DAMAGED_WRITE_OFF' : 'ADJUSTMENT';
      await tx.inventoryMovement.create({ data: { storeId: store.id, variantId: variant.id, bucket: input.bucket, quantity: input.delta, type: movementType, referenceType: 'inventory_adjustment', referenceId: requestId, reason: input.reason, actorId: user.id } });
      await tx.activityLog.create({ data: { actorId: user.id, action: input.override ? 'inventory.adjustment.override' : 'inventory.adjustment', module: 'inventory', referenceType: 'variant', referenceId: variant.publicId, reason: input.reason, requestId, beforeJson: { onHand: balance.on_hand, reserved: balance.reserved, damaged: balance.damaged }, afterJson: { onHand: updated.onHand, reserved: updated.reserved, damaged: updated.damaged } } });
      const response = { variantId: variant.publicId, sku: variant.sku, storeId: store.publicId, bucket: input.bucket.toLowerCase(), delta: input.delta, onHand: updated.onHand, reserved: updated.reserved, available: updated.onHand - updated.reserved, damaged: updated.damaged };
      await tx.idempotencyRecord.create({ data: { scope, key: idempotencyKey, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replayed: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId, result.replayed ? 200 : 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002' && retryScope && retryKey && retryHash) {
      const existing = await db.idempotencyRecord.findUnique({ where: { scope_key: { scope: retryScope, key: retryKey } } });
      if (existing && existing.expiresAt > new Date() && existing.requestHash === retryHash && existing.responseJson) return success(existing.responseJson as object, requestId);
      return toErrorResponse(new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This idempotency key was already used with a different request.'), requestId);
    }
    return toErrorResponse(error, requestId);
  }
}
