import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { normalisePhone, validatePrimaryPhones } from '@/backend/modules/customers/domain/phone';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ customerId: string }> };
const phoneSchema = z.object({ phone: z.string().trim().min(1).max(30), isPrimary: z.boolean() }).strict();
const patchSchema = z.object({ version: z.number().int().positive(), name: z.string().trim().min(2).max(160), notes: z.string().trim().max(5000).nullable(), phones: z.array(phoneSchema).min(1).max(10) }).strict();

export async function GET(_request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    await requireUser('customers.view');
    const { customerId } = await params;
    const customer = await db.customer.findUnique({ where: { publicId: customerId }, include: { phones: { orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }] }, addresses: { orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }] }, orders: { orderBy: { orderDate: 'desc' }, take: 100, select: { publicId: true, number: true, orderDate: true, channel: true, status: true, customerCollectableAmount: true } }, _count: { select: { orders: true } } } });
    if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
    const totals = await db.order.aggregate({ where: { customerId: customer.id, status: { notIn: ['CANCELLED', 'RETURNED', 'DAMAGED'] } }, _sum: { customerCollectableAmount: true }, _avg: { customerCollectableAmount: true } });
    const totalPurchaseValue = totals._sum.customerCollectableAmount?.toFixed(2) ?? '0.00';
    return success({ id: customer.publicId, name: customer.name, notes: customer.notes, status: customer.status.toLowerCase(), phones: customer.phones.map((phone) => ({ phone: phone.phone, isPrimary: phone.isPrimary })), addresses: customer.addresses.map((address) => ({ id: address.publicId, label: address.label, address: address.address, district: address.district, additionalInformation: address.additionalInformation, isDefault: address.isDefault })), summary: { orderCount: customer._count.orders, totalPurchaseValue, averageOrderValue: totals._avg.customerCollectableAmount?.toFixed(2) ?? '0.00', lastOrderAt: customer.orders[0]?.orderDate.toISOString() ?? null }, orders: customer.orders.map((order) => ({ id: order.publicId, number: order.number, orderDate: order.orderDate.toISOString(), channel: order.channel.toLowerCase(), status: order.status.toLowerCase(), total: order.customerCollectableAmount.toFixed(2) })), version: customer.version }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function PATCH(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('customers.edit');
    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the customer details.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data;
    validatePrimaryPhones(input.phones);
    const normalized = input.phones.map((phone) => ({ ...phone, normalisedPhone: normalisePhone(phone.phone) }));
    if (new Set(normalized.map((phone) => phone.normalisedPhone)).size !== normalized.length) throw new AppError(422, 'DUPLICATE_CUSTOMER_PHONE', 'This customer cannot have the same phone number twice.');
    const { customerId } = await params;
    const updated = await db.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { publicId: customerId } });
      if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
      if (customer.version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This customer changed. Reload before saving.', undefined, { currentVersion: customer.version });
      const result = await tx.customer.updateMany({ where: { id: customer.id, version: input.version }, data: { name: input.name, notes: input.notes, version: { increment: 1 } } });
      if (result.count !== 1) throw new AppError(409, 'VERSION_CONFLICT', 'This customer changed. Reload before saving.');
      await tx.customerPhone.deleteMany({ where: { customerId: customer.id } });
      await tx.customerPhone.createMany({ data: normalized.map((phone) => ({ customerId: customer.id, phone: phone.phone, normalisedPhone: phone.normalisedPhone, phoneType: phone.isPrimary ? 'PRIMARY' : 'ALTERNATIVE', isPrimary: phone.isPrimary })) });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'customer.updated', module: 'customers', referenceType: 'customer', referenceId: customer.publicId, requestId, beforeJson: { name: customer.name, notes: customer.notes, version: customer.version }, afterJson: { name: input.name, notes: input.notes, version: input.version + 1 } } });
      return tx.customer.findUniqueOrThrow({ where: { id: customer.id }, include: { phones: { orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }] } } });
    }, { isolationLevel: 'Serializable' });
    return success({ id: updated.publicId, name: updated.name, notes: updated.notes, phones: updated.phones.map((phone) => ({ phone: phone.phone, isPrimary: phone.isPrimary })), version: updated.version }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function DELETE(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('customers.delete');
    const { customerId } = await params;
    await db.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { publicId: customerId }, include: { _count: { select: { orders: true } } } });
      if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
      if (customer._count.orders > 0) throw new AppError(409, 'CUSTOMER_HAS_ORDER_HISTORY', 'Customers with order history must be archived instead.');
      await tx.customerAddress.deleteMany({ where: { customerId: customer.id } });
      await tx.customer.delete({ where: { id: customer.id } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'customer.deleted', module: 'customers', referenceType: 'customer', referenceId: customer.publicId, requestId, beforeJson: { name: customer.name } } });
    });
    return success({ deleted: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
