import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ customerId: string; action: string }> };
const schema = z.object({ reason: z.string().trim().min(5).max(500).optional() }).strict();

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const { customerId, action } = await params;
    if (action !== 'archive' && action !== 'restore') throw new AppError(404, 'NOT_FOUND', 'Action not found.');
    const permission = action === 'archive' ? 'customers.archive' : 'customers.restore';
    const user = await requireUser(permission);
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the action details.');
    const result = await db.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { publicId: customerId } });
      if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
      const expected = action === 'archive' ? 'ACTIVE' : 'ARCHIVED';
      if (customer.status !== expected) throw new AppError(409, 'INVALID_CUSTOMER_STATE', `Only ${expected.toLowerCase()} customers may be ${action}d.`);
      if (action === 'archive') {
        const history = await tx.customer.findUnique({ where: { id: customer.id }, include: { _count: { select: { orders: true } } } });
        if (!history?._count.orders) throw new AppError(409, 'CUSTOMER_NO_HISTORY', 'Customers without order history should be deleted instead of archived.');
      }
      const update = await tx.customer.updateMany({ where: { id: customer.id, status: expected, version: customer.version }, data: { status: action === 'archive' ? 'ARCHIVED' : 'ACTIVE', version: { increment: 1 } } });
      if (!update.count) throw new AppError(409, 'VERSION_CONFLICT', 'This customer changed. Reload and retry.');
      await tx.activityLog.create({ data: { actorId: user.id, action: `customer.${action}d`, module: 'customers', referenceType: 'customer', referenceId: customer.publicId, reason: parsed.data.reason ?? null, requestId, beforeJson: { status: customer.status }, afterJson: { status: action === 'archive' ? 'ARCHIVED' : 'ACTIVE' } } });
      return { id: customer.publicId, status: action === 'archive' ? 'archived' : 'active', version: customer.version + 1 };
    });
    return success(result, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
