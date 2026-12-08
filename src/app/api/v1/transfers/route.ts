import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { assertTransferStoresAreDifferent } from '@/backend/modules/inventory/domain/transfers';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const createSchema = z.object({ sourceStoreId: z.string().min(1), destinationStoreId: z.string().min(1), note: z.string().trim().max(500).nullable().optional(), lines: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1).max(100000) }).strict()).min(1).max(500) }).strict();
const listSchema = z.object({ page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().refine((n) => [10,25,50,100].includes(n)).default(25), status: z.enum(['DRAFT','IN_TRANSIT','RECEIVED','CANCELLED']).optional(), storeId: z.string().optional() });

export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('transfers.view');
    const parsed = listSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) throw new AppError(400, 'INVALID_QUERY', 'One or more transfer filters are invalid.');
    const { page, perPage, status, storeId } = parsed.data;
    const store = storeId ? await db.store.findUnique({ where: { publicId: storeId } }) : undefined;
    if (storeId && !store) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found.');
    if (store && !user.isAdministrator && !user.assignedStores.some((assigned) => assigned.id === store.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You cannot view transfers for this store.');
    const assigned = !user.isAdministrator && !store ? await db.store.findMany({ where: { publicId: { in: user.assignedStores.map((item) => item.id) } }, select: { id: true } }) : [];
    const where = { ...(status ? { status } : {}), ...(store ? { OR: [{ sourceStoreId: store.id }, { destinationStoreId: store.id }] } : !user.isAdministrator ? { OR: [{ sourceStoreId: { in: assigned.map((item) => item.id) } }, { destinationStoreId: { in: assigned.map((item) => item.id) } }] } : {}) };
    const [rows, totalItems] = await db.$transaction([db.transfer.findMany({ where, include: { sourceStore: true, destinationStore: true, lines: true }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * perPage, take: perPage }), db.transfer.count({ where })]);
    const data = rows.map((transfer) => ({ id: transfer.publicId, number: transfer.number, status: transfer.status.toLowerCase(), sourceStore: { id: transfer.sourceStore.publicId, name: transfer.sourceStore.name }, destinationStore: { id: transfer.destinationStore.publicId, name: transfer.destinationStore.name }, lineCount: transfer.lines.length, totalUnits: transfer.lines.reduce((sum, line) => sum + line.quantity, 0), createdAt: transfer.createdAt.toISOString(), sentAt: transfer.sentAt?.toISOString() ?? null, receivedAt: transfer.receivedAt?.toISOString() ?? null, version: transfer.version }));
    return Response.json({ data, meta: { page, perPage, totalItems, totalPages: Math.ceil(totalItems / perPage), requestId } });
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('transfers.create');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the transfer lines and stores.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const input = parsed.data;
    assertTransferStoresAreDifferent(input.sourceStoreId, input.destinationStoreId);
    if (new Set(input.lines.map((line) => line.variantId)).size !== input.lines.length) throw new AppError(422, 'DUPLICATE_TRANSFER_LINE', 'Each variant can appear only once in a transfer.');
    const digest = hashRequest(input); const scope = `transfer.create:${user.id}`;
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) {
        if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.');
        return { data: previous.responseJson as object, replay: true };
      }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const [source, destination] = await Promise.all([tx.store.findUnique({ where: { publicId: input.sourceStoreId } }), tx.store.findUnique({ where: { publicId: input.destinationStoreId } })]);
      if (!source || source.status !== 'ACTIVE' || !destination || destination.status !== 'ACTIVE') throw new AppError(404, 'STORE_NOT_FOUND', 'Source or destination store is unavailable.');
      if (!user.isAdministrator && !user.assignedStores.some((assigned) => assigned.id === source.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You are not assigned to the source store.');
      const variants = await tx.productVariant.findMany({ where: { publicId: { in: input.lines.map((line) => line.variantId) }, status: 'ACTIVE' } });
      if (variants.length !== input.lines.length) throw new AppError(422, 'INVALID_VARIANT', 'One or more variants are unavailable.');
      const byPublicId = new Map(variants.map((variant) => [variant.publicId, variant]));
      const sequence = await tx.systemSequence.upsert({ where: { key: 'transfer' }, create: { key: 'transfer', value: 1 }, update: { value: { increment: 1 } } });
      const number = `TR-${String(sequence.value).padStart(6, '0')}`;
      const lines = input.lines.map((line) => {
        const variant = byPublicId.get(line.variantId)!;
        return { variantId: variant.id, skuSnapshot: variant.sku, titleSnapshot: variant.title, quantity: line.quantity };
      });
      const transfer = await tx.transfer.create({ data: { number, sourceStoreId: source.id, destinationStoreId: destination.id, note: input.note ?? null, createdBy: user.id, lines: { create: lines } } });
      const response = { id: transfer.publicId, number, status: 'draft', lineCount: input.lines.length, version: transfer.version };
      await tx.activityLog.create({ data: { actorId: user.id, action: 'transfer.created', module: 'inventory', referenceType: 'transfer', referenceId: transfer.publicId, requestId, afterJson: response } });
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: response, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data: response, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId, result.replay ? 200 : 201);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'DUPLICATE_TRANSFER', 'This transfer request conflicts with an existing record.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
