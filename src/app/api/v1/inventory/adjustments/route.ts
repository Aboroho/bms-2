import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { Prisma } from '@/generated/prisma/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { assertAdjustment } from '@/backend/modules/inventory/domain/stock';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const schema = z.object({ storeId: z.string().min(1), variantId: z.string().min(1), bucket: z.enum(['ON_HAND', 'DAMAGED']), delta: z.number().int().min(-100000).max(100000).refine((value) => value !== 0), reason: z.string().trim().min(5).max(500), override: z.boolean().default(false) }).strict();
const listSchema = z.object({ page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().refine((value) => [10, 25, 50, 100].includes(value)).default(25), storeId: z.string().optional(), from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional(), reason: z.string().trim().max(100).optional(), type: z.enum(['adjustment', 'damaged_write_off']).optional(), userId: z.string().optional() }).refine((value) => !value.from || !value.to || new Date(value.from) <= new Date(value.to));

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    await requireUser('inventory.view');
    const parsed = listSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) throw new AppError(400, 'INVALID_QUERY', 'One or more adjustment filters are invalid.');
    const input = parsed.data;
    const store = input.storeId ? await db.store.findUnique({ where: { publicId: input.storeId }, select: { id: true } }) : null;
    if (input.storeId && !store) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found.');
    const actor = input.userId ? await db.user.findUnique({ where: { publicId: input.userId }, select: { id: true } }) : null;
    if (input.userId && !actor) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    const where: Prisma.InventoryMovementWhereInput = { type: input.type === 'damaged_write_off' ? 'DAMAGED_WRITE_OFF' : input.type === 'adjustment' ? 'ADJUSTMENT' : { in: ['ADJUSTMENT', 'DAMAGED_WRITE_OFF'] }, ...(store ? { storeId: store.id } : {}), ...(actor ? { actorId: actor.id } : {}), ...(input.reason ? { reason: { contains: input.reason } } : {}), ...(input.from || input.to ? { createdAt: { ...(input.from ? { gte: new Date(input.from) } : {}), ...(input.to ? { lte: new Date(input.to) } : {}) } } : {}) };
    const [movements, totalItems, stores] = await Promise.all([
      db.inventoryMovement.findMany({ where, include: { store: { select: { publicId: true, name: true } }, variant: { include: { product: { select: { publicId: true, title: true } } } }, actor: { select: { publicId: true, name: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (input.page - 1) * input.perPage, take: input.perPage }),
      db.inventoryMovement.count({ where }),
      db.store.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { publicId: true, name: true } }),
    ]);
    const referenceIds = movements.map((item) => item.referenceId).filter((id): id is string => !!id);
    const logs = await db.activityLog.findMany({ where: { requestId: { in: referenceIds }, action: { in: ['inventory.adjustment', 'inventory.adjustment.override'] } }, select: { requestId: true, action: true } });
    const overrides = new Set(logs.filter((log) => log.action === 'inventory.adjustment.override').map((log) => log.requestId));
    const data = movements.map((item) => ({ id: item.publicId, adjustmentNumber: `ADJ-${String(item.id).padStart(6, '0')}`, store: { id: item.store.publicId, name: item.store.name }, product: item.variant.product.title, productId: item.variant.product.publicId, variantId: item.variant.publicId, sku: item.variant.sku, variant: item.variant.title, bucket: item.bucket.toLowerCase(), type: item.type.toLowerCase(), quantityChange: item.quantity, reason: item.reason, overrideApplied: !!item.referenceId && overrides.has(item.referenceId), actor: item.actor ? { id: item.actor.publicId, name: item.actor.name } : { id: null, name: 'System' }, createdAt: item.createdAt.toISOString() }));
    return Response.json({ data, meta: { page: input.page, perPage: input.perPage, totalItems, totalPages: Math.ceil(totalItems / input.perPage), stores: stores.map((item) => ({ id: item.publicId, name: item.name })), requestId } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return toErrorResponse(error, requestId); }
}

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
      const movement = await tx.inventoryMovement.create({ data: { storeId: store.id, variantId: variant.id, bucket: input.bucket, quantity: input.delta, type: movementType, referenceType: 'inventory_adjustment', referenceId: requestId, reason: input.reason, actorId: user.id } });
      await tx.activityLog.create({ data: { actorId: user.id, action: input.override ? 'inventory.adjustment.override' : 'inventory.adjustment', module: 'inventory', referenceType: 'variant', referenceId: variant.publicId, reason: input.reason, requestId, beforeJson: { onHand: balance.on_hand, reserved: balance.reserved, damaged: balance.damaged }, afterJson: { onHand: updated.onHand, reserved: updated.reserved, damaged: updated.damaged } } });
      const response = { id: movement.publicId, adjustmentNumber: `ADJ-${String(movement.id).padStart(6, '0')}`, variantId: variant.publicId, sku: variant.sku, storeId: store.publicId, bucket: input.bucket.toLowerCase(), delta: input.delta, onHand: updated.onHand, reserved: updated.reserved, available: updated.onHand - updated.reserved, damaged: updated.damaged };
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
