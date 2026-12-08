import { randomUUID } from 'node:crypto';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { success, toErrorResponse } from '@/backend/shared/http/errors';
export async function GET() {
  const requestId = randomUUID();
  try {
    const user = await requireUser('transfers.create');
    const stores = await db.store.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { publicId: true, name: true } });
    return success(stores.map((store) => ({ id: store.publicId, name: store.name, canTransferOut: user.isAdministrator || user.assignedStores.some((assigned) => assigned.id === store.publicId) })), requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
