import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const storeInput = z.object({ name: z.string().trim().min(1).max(120), code: z.string().trim().toUpperCase().min(2).max(32).regex(/^[A-Z0-9_-]+$/), type: z.enum(['STORE', 'WAREHOUSE']), address: z.string().trim().max(2000).nullable().optional(), phone: z.string().trim().max(32).nullable().optional(), status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE') }).strict();

export async function GET() {
  const requestId = randomUUID();
  try {
    await requireUser('settings.manage');
    const stores = await db.store.findMany({ orderBy: [{ status: 'asc' }, { name: 'asc' }], include: { _count: { select: { userStores: true, movements: true, orders: true, purchases: true } }, balances: { where: { OR: [{ onHand: { gt: 0 } }, { reserved: { gt: 0 } }, { pendingInspection: { gt: 0 } }, { damaged: { gt: 0 } }] }, select: { onHand: true, reserved: true } } } });
    return success(stores.map((store) => ({ id: store.publicId, name: store.name, code: store.code, type: store.type, address: store.address, phone: store.phone, status: store.status, userCount: store._count.userStores, movementCount: store._count.movements, orderCount: store._count.orders, purchaseCount: store._count.purchases, nonzeroBalances: store.balances.length })), requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('settings.manage'); const parsed = storeInput.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide a store name, code and type.');
    const input = parsed.data;
    const store = await db.$transaction(async (tx) => {
      const created = await tx.store.create({ data: { name: input.name, code: input.code, type: input.type, address: input.address || null, phone: input.phone || null, status: input.status } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'settings.store_created', module: 'settings', referenceType: 'store', referenceId: created.publicId, requestId, afterJson: { name: created.name, code: created.code, type: created.type, status: created.status } } });
      return { id: created.publicId, name: created.name, code: created.code, type: created.type, status: created.status };
    });
    return success(store, requestId, 201);
  } catch (error) { return toErrorResponse(error, requestId); }
}
