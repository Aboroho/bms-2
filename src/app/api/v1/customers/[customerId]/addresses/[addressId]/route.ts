import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ customerId: string; addressId: string }> };
const schema = z.object({ label: z.string().trim().max(80).nullable().optional(), address: z.string().trim().min(3).max(5000), district: z.string().trim().min(2).max(100), additionalInformation: z.string().trim().max(2000).nullable().optional() }).strict();

export async function PATCH(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('customers.edit');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the address details.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const { customerId, addressId } = await params;
    const updated = await db.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { publicId: customerId } });
      if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
      const current = await tx.customerAddress.findFirst({ where: { publicId: addressId, customerId: customer.id } });
      if (!current) throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Customer address not found.');
      const address = await tx.customerAddress.update({ where: { id: current.id }, data: parsed.data });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'customer.address_updated', module: 'customers', referenceType: 'customer', referenceId: customer.publicId, requestId, beforeJson: { addressId: current.publicId, district: current.district }, afterJson: { addressId: address.publicId, district: address.district } } });
      return address;
    });
    return success({ id: updated.publicId, label: updated.label, address: updated.address, district: updated.district, additionalInformation: updated.additionalInformation, isDefault: updated.isDefault }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function DELETE(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('customers.edit');
    const { customerId, addressId } = await params;
    await db.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { publicId: customerId } });
      if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
      const address = await tx.customerAddress.findFirst({ where: { publicId: addressId, customerId: customer.id } });
      if (!address) throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Customer address not found.');
      const orderUsesAddress = await tx.order.count({ where: { addressId: address.id } });
      if (orderUsesAddress) await tx.order.updateMany({ where: { addressId: address.id }, data: { addressId: null } });
      await tx.customerAddress.delete({ where: { id: address.id } });
      if (address.isDefault) {
        const next = await tx.customerAddress.findFirst({ where: { customerId: customer.id }, orderBy: { updatedAt: 'desc' } });
        if (next) await tx.customerAddress.update({ where: { id: next.id }, data: { isDefault: true } });
      }
      await tx.activityLog.create({ data: { actorId: user.id, action: 'customer.address_deleted', module: 'customers', referenceType: 'customer', referenceId: customer.publicId, requestId, beforeJson: { addressId: address.publicId, district: address.district } } });
    });
    return success({ deleted: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
