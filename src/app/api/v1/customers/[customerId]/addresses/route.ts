import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ customerId: string }> };
const schema = z.object({ label: z.string().trim().max(80).nullable().optional(), address: z.string().trim().min(3).max(5000), district: z.string().trim().min(2).max(100), additionalInformation: z.string().trim().max(2000).nullable().optional(), isDefault: z.boolean().default(false) }).strict();

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('customers.edit');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the address details.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const { customerId } = await params;
    const address = await db.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { publicId: customerId } });
      if (!customer || customer.status !== 'ACTIVE') throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Active customer not found.');
      const count = await tx.customerAddress.count({ where: { customerId: customer.id } });
      const isDefault = parsed.data.isDefault || count === 0;
      if (isDefault) await tx.customerAddress.updateMany({ where: { customerId: customer.id, isDefault: true }, data: { isDefault: false } });
      const created = await tx.customerAddress.create({ data: { ...parsed.data, isDefault, customerId: customer.id } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'customer.address_created', module: 'customers', referenceType: 'customer', referenceId: customer.publicId, requestId, afterJson: { addressId: created.publicId, district: created.district } } });
      return created;
    });
    return success({ id: address.publicId, label: address.label, address: address.address, district: address.district, additionalInformation: address.additionalInformation, isDefault: address.isDefault }, requestId, 201);
  } catch (error) { return toErrorResponse(error, requestId); }
}
