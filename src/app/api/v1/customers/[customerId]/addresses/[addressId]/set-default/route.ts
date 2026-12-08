import { randomUUID } from 'node:crypto';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ customerId: string; addressId: string }> };

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('customers.edit');
    const { customerId, addressId } = await params;
    const address = await db.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { publicId: customerId } });
      if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
      const selected = await tx.customerAddress.findFirst({ where: { publicId: addressId, customerId: customer.id } });
      if (!selected) throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Customer address not found.');
      await tx.customerAddress.updateMany({ where: { customerId: customer.id }, data: { isDefault: false } });
      const updated = await tx.customerAddress.update({ where: { id: selected.id }, data: { isDefault: true } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'customer.address_default_changed', module: 'customers', referenceType: 'customer', referenceId: customer.publicId, requestId, afterJson: { addressId: selected.publicId } } });
      return updated;
    }, { isolationLevel: 'Serializable' });
    return success({ id: address.publicId, isDefault: address.isDefault }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
