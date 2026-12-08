import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const supplierSchema = z.object({ name: z.string().trim().min(1).max(160), contactPerson: z.string().trim().max(120).nullable().optional(), phone: z.string().trim().max(32).nullable().optional(), email: z.string().trim().email().max(190).nullable().optional(), address: z.string().max(5000).nullable().optional(), note: z.string().max(5000).nullable().optional() }).strict();

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    await requireUser('suppliers.view');
    const params = new URL(request.url).searchParams;
    const page = Math.max(1, Number(params.get('page') || 1)); const perPage = [10, 25, 50, 100].includes(Number(params.get('perPage'))) ? Number(params.get('perPage')) : 25;
    const search = (params.get('search') ?? '').trim().slice(0, 100);
    const where = { status: 'ACTIVE' as const, ...(search ? { OR: [{ name: { contains: search } }, { phone: { contains: search } }, { email: { contains: search } }] } : {}) };
    const [data, totalItems] = await db.$transaction([db.supplier.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * perPage, take: perPage, include: { _count: { select: { purchases: true } } } }), db.supplier.count({ where })]);
    return Response.json({ data: data.map((supplier) => ({ id: supplier.publicId, name: supplier.name, contactPerson: supplier.contactPerson, phone: supplier.phone, email: supplier.email, address: supplier.address, note: supplier.note, status: supplier.status.toLowerCase(), purchaseCount: supplier._count.purchases })), meta: { page, perPage, totalItems, totalPages: Math.ceil(totalItems / perPage), requestId } });
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('suppliers.manage');
    const parsed = supplierSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the supplier details.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const supplier = await db.$transaction(async (tx) => {
      const row = await tx.supplier.create({ data: { ...parsed.data } });
      await tx.activityLog.create({ data: { actorId: user.id, action: 'supplier.created', module: 'purchasing', referenceType: 'supplier', referenceId: row.publicId, requestId, afterJson: { name: row.name } } });
      return row;
    });
    return success({ id: supplier.publicId, name: supplier.name }, requestId, 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'DUPLICATE_SUPPLIER', 'A supplier with these details already exists.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
