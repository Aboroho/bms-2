import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { normalisePhone } from '@/backend/modules/customers/domain/phone';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const schema = z.object({ phone: z.string().trim().min(1).max(30) }).strict();

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    if (!user.permissions.includes('customers.create') && !user.permissions.includes('orders.create')) throw new AppError(403, 'FORBIDDEN', 'You cannot search customer phone numbers.');
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a valid phone number.');
    const normalisedPhone = normalisePhone(parsed.data.phone);
    const matches = await db.customerPhone.findMany({
      where: { normalisedPhone, customer: { status: 'ACTIVE' } },
      include: { customer: { include: { phones: { orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }] }, addresses: { orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }] }, orders: { orderBy: { orderDate: 'desc' }, take: 1, select: { orderDate: true } }, _count: { select: { orders: true, addresses: true } } } } },
    });
    const unique = new Map(matches.map(({ customer }) => [customer.id, customer]));
    const data = [...unique.values()].map((customer) => ({ id: customer.publicId, name: customer.name, primaryPhone: customer.phones.find((phone) => phone.isPrimary)?.phone ?? null, alternativePhone: customer.phones.find((phone) => !phone.isPrimary)?.phone ?? null, addressCount: customer._count.addresses, defaultAddress: customer.addresses[0] ? { id: customer.addresses[0].publicId, address: customer.addresses[0].address, district: customer.addresses[0].district } : null, orderCount: customer._count.orders, lastOrderAt: customer.orders[0]?.orderDate.toISOString() ?? null }));
    return success({ matches: data }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
