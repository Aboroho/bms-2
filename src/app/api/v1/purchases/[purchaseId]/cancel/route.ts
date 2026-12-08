import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';
type Params = { params: Promise<{ purchaseId: string }> };

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('purchases.cancel');
    const parsed = z.object({ version: z.number().int().positive(), reason: z.string().trim().min(5).max(500) }).strict().safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'A current version and cancellation reason are required.');
    const { purchaseId } = await params;
    const result = await db.$transaction(async (tx) => {
      const purchase = await tx.purchase.findUnique({ where: { publicId: purchaseId }, include: { _count: { select: { batches: true } } } });
      if (!purchase) throw new AppError(404, 'PURCHASE_NOT_FOUND', 'Purchase not found.');
      const locked = await tx.$queryRaw<Array<{ id: number; version: number; status: string }>>`SELECT id, version, status FROM purchases WHERE id = ${purchase.id} FOR UPDATE`;
      if (!locked[0]) throw new AppError(404, 'PURCHASE_NOT_FOUND', 'Purchase not found.');
      if (locked[0].version !== parsed.data.version) throw new AppError(409, 'VERSION_CONFLICT', 'This purchase changed. Reload before cancelling.', undefined, { currentVersion: locked[0].version });
      if (locked[0].status === 'CANCELLED') return { id: purchase.publicId, status: 'cancelled' };
      if (locked[0].status !== 'PENDING' || purchase._count.batches > 0) throw new AppError(409, 'PURCHASE_ALREADY_RECEIVED', 'A purchase can only be cancelled before any stock is received.');
      await tx.purchase.update({ where: { id: purchase.id }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'purchase.cancelled', module: 'purchasing', referenceType: 'purchase', referenceId: purchase.publicId, reason: parsed.data.reason, requestId, beforeJson: { status: locked[0].status }, afterJson: { status: 'CANCELLED' } } });
      return { id: purchase.publicId, status: 'cancelled' };
    }, { isolationLevel: 'Serializable' });
    return success(result, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
