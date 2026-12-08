import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { hashRequest } from '@/backend/shared/security/crypto';
import { assertTransferStoresAreDifferent } from '@/backend/modules/inventory/domain/transfers';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';
type Params = { params: Promise<{ transferId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    const user = await requireUser('transfers.view');
    const { transferId } = await params;
    const transfer = await db.transfer.findUnique({ where: { publicId: transferId }, include: { sourceStore: true, destinationStore: true, lines: { include: { variant: true } } } });
    if (!transfer) throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
    if (!user.isAdministrator && !user.assignedStores.some((store) => [transfer.sourceStore.publicId, transfer.destinationStore.publicId].includes(store.id))) throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
    return success({ id: transfer.publicId, number: transfer.number, status: transfer.status.toLowerCase(), note: transfer.note, version: transfer.version, sourceStore: { id: transfer.sourceStore.publicId, name: transfer.sourceStore.name }, destinationStore: { id: transfer.destinationStore.publicId, name: transfer.destinationStore.name }, lines: transfer.lines.map((line) => ({ variantId: line.variant.publicId, sku: line.skuSnapshot, title: line.titleSnapshot, quantity: line.quantity })), createdAt: transfer.createdAt.toISOString(), sentAt: transfer.sentAt?.toISOString() ?? null, receivedAt: transfer.receivedAt?.toISOString() ?? null, cancelledAt: transfer.cancelledAt?.toISOString() ?? null }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}

const editSchema = z.object({ version: z.number().int().positive(), sourceStoreId: z.string().min(1), destinationStoreId: z.string().min(1), note: z.string().trim().max(500).nullable().optional(), lines: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1).max(100000) }).strict()).min(1).max(500) }).strict();

export async function PATCH(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const user = await requireUser('transfers.create');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const parsed = editSchema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Check the draft transfer details.');
    const input = parsed.data; const { transferId } = await params;
    assertTransferStoresAreDifferent(input.sourceStoreId, input.destinationStoreId);
    if (new Set(input.lines.map((line) => line.variantId)).size !== input.lines.length) throw new AppError(422, 'DUPLICATE_TRANSFER_LINE', 'Each variant can appear only once.');
    const scope = `transfer.edit:${user.id}:${transferId}`; const digest = hashRequest(input);
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) { if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.'); return { data: previous.responseJson as object, replay: true }; }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const transfer = await tx.transfer.findUnique({ where: { publicId: transferId } });
      if (!transfer) throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
      const locked = await tx.$queryRaw<Array<{ status: string; version: number }>>`SELECT status, version FROM transfers WHERE id = ${transfer.id} FOR UPDATE`;
      if (!locked[0]) throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
      if (locked[0].version !== input.version) throw new AppError(409, 'VERSION_CONFLICT', 'This transfer changed. Reload before editing.', undefined, { currentVersion: locked[0].version });
      if (locked[0].status !== 'DRAFT') throw new AppError(409, 'TRANSFER_NOT_EDITABLE', 'Only a Draft transfer can be edited.');
      const [source, destination] = await Promise.all([tx.store.findUnique({ where: { publicId: input.sourceStoreId } }), tx.store.findUnique({ where: { publicId: input.destinationStoreId } })]);
      if (!source || source.status !== 'ACTIVE' || !destination || destination.status !== 'ACTIVE') throw new AppError(404, 'STORE_NOT_FOUND', 'Source or destination is unavailable.');
      if (!user.isAdministrator && !user.assignedStores.some((item) => item.id === source.publicId)) throw new AppError(403, 'STORE_ACCESS_DENIED', 'You are not assigned to the source store.');
      const variants = await tx.productVariant.findMany({ where: { publicId: { in: input.lines.map((line) => line.variantId) }, status: 'ACTIVE' } });
      if (variants.length !== input.lines.length) throw new AppError(422, 'INVALID_VARIANT', 'One or more variants are unavailable.');
      const variantMap = new Map(variants.map((variant) => [variant.publicId, variant]));
      await tx.transferLine.deleteMany({ where: { transferId: transfer.id } });
      const replacementLines = input.lines.map((line) => {
        const variant = variantMap.get(line.variantId)!;
        return { variantId: variant.id, skuSnapshot: variant.sku, titleSnapshot: variant.title, quantity: line.quantity };
      });
      await tx.transfer.update({ where: { id: transfer.id }, data: { sourceStoreId: source.id, destinationStoreId: destination.id, note: input.note ?? null, version: { increment: 1 }, lines: { create: replacementLines } } });
      const data = { id: transfer.publicId, number: transfer.number, status: 'draft', version: input.version + 1 };
      await tx.activityLog.create({ data: { actorId: user.id, action: 'transfer.edited', module: 'inventory', referenceType: 'transfer', referenceId: transfer.publicId, requestId, afterJson: data } });
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: data, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return toErrorResponse(new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This update conflicts with an existing record.'), requestId);
    return toErrorResponse(error, requestId);
  }
}
