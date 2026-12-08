import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { normalisePhone, validatePrimaryPhones } from '@/backend/modules/customers/domain/phone';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const querySchema = z.object({ page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().refine((n) => [10, 25, 50, 100].includes(n)).default(25), search: z.string().trim().max(100).optional(), status: z.enum(['ACTIVE', 'ARCHIVED']).optional() });
const addressSchema = z.object({ label: z.string().trim().max(80).nullable().optional(), address: z.string().trim().min(3).max(5000), district: z.string().trim().min(2).max(100), additionalInformation: z.string().trim().max(2000).nullable().optional(), isDefault: z.boolean().default(false) }).strict();
const createSchema = z.object({ name: z.string().trim().min(2).max(160), primaryPhone: z.string().trim().min(1).max(30), alternativePhone: z.string().trim().max(30).nullable().optional(), notes: z.string().trim().max(5000).nullable().optional(), addresses: z.array(addressSchema).max(20).default([]) }).strict();

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    await requireUser('customers.view');
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) throw new AppError(400, 'INVALID_QUERY', 'One or more customer filters are invalid.');
    const { page, perPage, search, status } = parsed.data;
    const where = { status: status ?? 'ACTIVE' as const, ...(search ? { OR: [
      { name: { contains: search } },
      { phones: { some: { phone: { contains: search } } } },
      { phones: { some: { normalisedPhone: { contains: search.replace(/\D/g, '') || search } } } },
    ] } : {}) };
    const [rows, totalItems] = await db.$transaction([
      db.customer.findMany({ where, include: { phones: { orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }] }, addresses: { where: { isDefault: true }, take: 1 }, orders: { orderBy: { orderDate: 'desc' }, take: 1, select: { orderDate: true } }, _count: { select: { orders: true, addresses: true } } }, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (page - 1) * perPage, take: perPage }),
      db.customer.count({ where }),
    ]);
    const customerIds = rows.map((row) => row.id);
    const phoneKeys = [...new Set(rows.flatMap((row) => row.phones.map((phone) => phone.normalisedPhone)))];
    const [purchaseTotals, phones] = await Promise.all([
      customerIds.length ? db.order.groupBy({ by: ['customerId'], where: { customerId: { in: customerIds }, status: { notIn: ['CANCELLED', 'RETURNED', 'DAMAGED'] } }, _sum: { customerCollectableAmount: true } }) : Promise.resolve([]),
      phoneKeys.length ? db.customerPhone.findMany({ where: { customer: { status: 'ACTIVE' }, normalisedPhone: { in: phoneKeys } }, select: { normalisedPhone: true } }) : Promise.resolve([]),
    ]);
    const totalsByCustomer = new Map(purchaseTotals.map((entry) => [entry.customerId, entry._sum.customerCollectableAmount?.toFixed(2) ?? '0.00']));
    const phoneUsage = new Map<string, number>();
    for (const phone of phones) phoneUsage.set(phone.normalisedPhone, (phoneUsage.get(phone.normalisedPhone) ?? 0) + 1);
    const data = rows.map((row) => {
      const primary = row.phones.find((phone) => phone.isPrimary);
      const others = row.phones.filter((phone) => !phone.isPrimary);
      const sharedCount = Math.max(0, ...[primary?.normalisedPhone, ...others.map((phone) => phone.normalisedPhone)].filter(Boolean).map((phone) => phoneUsage.get(phone!) ?? 0));
      return { id: row.publicId, name: row.name, primaryPhone: primary?.phone ?? null, alternativePhones: others.map((phone) => phone.phone), sharedPhoneCustomerCount: Math.max(0, sharedCount - 1), addressCount: row._count.addresses, defaultAddress: row.addresses[0] ? { id: row.addresses[0].publicId, address: row.addresses[0].address, district: row.addresses[0].district } : null, orderCount: row._count.orders, totalPurchaseValue: totalsByCustomer.get(row.id) ?? '0.00', lastOrderAt: row.orders[0]?.orderDate.toISOString() ?? null, status: row.status.toLowerCase(), updatedAt: row.updatedAt.toISOString() };
    });
    return Response.json({ data, meta: { page, perPage, totalItems, totalPages: Math.ceil(totalItems / perPage), requestId } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('customers.create');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the customer details.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data;
    const primaryPhone = normalisePhone(input.primaryPhone);
    const alternativePhone = input.alternativePhone?.trim() ? normalisePhone(input.alternativePhone) : null;
    if (alternativePhone && alternativePhone === primaryPhone) throw new AppError(422, 'DUPLICATE_CUSTOMER_PHONE', 'Primary and alternative phone numbers must be different.');
    if (input.addresses.length && input.addresses.filter((address) => address.isDefault).length !== 1) throw new AppError(422, 'DEFAULT_ADDRESS_REQUIRED', 'Choose exactly one default address.');
    validatePrimaryPhones([{ isPrimary: true }, ...(alternativePhone ? [{ isPrimary: false }] : [])]);
    const digest = hashRequest(input); const scope = `customer.create:${user.id}`;
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) {
        if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.');
        return { data: previous.responseJson as object, replay: true };
      }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const customer = await tx.customer.create({ data: {
        name: input.name, notes: input.notes ?? null,
        phones: { create: [
          { phone: input.primaryPhone, normalisedPhone: primaryPhone, phoneType: 'PRIMARY', isPrimary: true },
          ...(alternativePhone && input.alternativePhone ? [{ phone: input.alternativePhone, normalisedPhone: alternativePhone, phoneType: 'ALTERNATIVE', isPrimary: false }] : []),
        ] },
        addresses: { create: input.addresses },
      }, include: { addresses: true } });
      const response = { id: customer.publicId, name: customer.name, primaryPhone: input.primaryPhone, alternativePhone: input.alternativePhone ?? null, addresses: customer.addresses.map((address) => ({ id: address.publicId, address: address.address, district: address.district, isDefault: address.isDefault })), version: customer.version };
      await tx.activityLog.create({ data: { actorId: user.id, action: 'customer.created', module: 'customers', referenceType: 'customer', referenceId: customer.publicId, requestId, afterJson: { name: customer.name, phoneCount: alternativePhone ? 2 : 1, addressCount: customer.addresses.length } } });
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId, result.replay ? 200 : 201);
  } catch (error) { return toErrorResponse(error, requestId); }
}

