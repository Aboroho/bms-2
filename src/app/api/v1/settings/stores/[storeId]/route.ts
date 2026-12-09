import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ storeId: string }> };
const schema = z.object({ name: z.string().trim().min(1).max(120), code: z.string().trim().toUpperCase().min(2).max(32).regex(/^[A-Z0-9_-]+$/), type: z.enum(['STORE', 'WAREHOUSE']), address: z.string().trim().max(2000).nullable(), phone: z.string().trim().max(32).nullable(), status: z.enum(['ACTIVE', 'INACTIVE']) }).strict();

export async function PATCH(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('settings.manage'); const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide valid store details.');
    const { storeId } = await params; const input = parsed.data;
    const result = await db.$transaction(async (tx) => {
      const store = await tx.store.findUnique({ where: { publicId: storeId }, include: { balances: { where: { OR: [{ onHand: { gt: 0 } }, { reserved: { gt: 0 } }, { pendingInspection: { gt: 0 } }, { damaged: { gt: 0 } }] }, select: { onHand: true, reserved: true } } } });
      if (!store) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found.');
      if (store.status === 'ACTIVE' && input.status === 'INACTIVE') {
        const activeCount = await tx.store.count({ where: { status: 'ACTIVE' } });
        if (activeCount <= 1) throw new AppError(409, 'LAST_ACTIVE_STORE', 'At least one active store must remain.');
        const unfinishedOrders = await tx.order.count({ where: { storeId: store.id, status: { in: ['PENDING', 'PRE_ORDER', 'ON_HOLD', 'CONFIRMED', 'READY_TO_DISPATCH'] } } });
        const [activePurchases, activeTransfers, activeUsers] = await Promise.all([
          tx.purchase.count({ where: { storeId: store.id, status: { in: ['PENDING', 'PARTIALLY_RECEIVED'] } } }),
          tx.transfer.count({ where: { status: 'IN_TRANSIT', OR: [{ sourceStoreId: store.id }, { destinationStoreId: store.id }] } }),
          tx.userStore.count({ where: { storeId: store.id, user: { status: 'ACTIVE' } } }),
        ]);
        if (store.balances.length || unfinishedOrders || activePurchases || activeTransfers || activeUsers) throw new AppError(409, 'STORE_HAS_OPEN_OPERATIONS', 'A store with stock, active staff assignments, open orders, pending purchases, or in-transit transfers cannot be deactivated. Resolve those records first.');
      }
      const before = { name: store.name, code: store.code, type: store.type, address: store.address, phone: store.phone, status: store.status };
      const updated = await tx.store.update({ where: { id: store.id }, data: { name: input.name, code: input.code, type: input.type, address: input.address, phone: input.phone, status: input.status } });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'settings.store_updated', module: 'settings', referenceType: 'store', referenceId: store.publicId, requestId, beforeJson: before, afterJson: { name: updated.name, code: updated.code, type: updated.type, address: updated.address, phone: updated.phone, status: updated.status } } });
      return { id: updated.publicId, name: updated.name, code: updated.code, type: updated.type, address: updated.address, phone: updated.phone, status: updated.status };
    }, { isolationLevel: 'Serializable' });
    return success(result, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
