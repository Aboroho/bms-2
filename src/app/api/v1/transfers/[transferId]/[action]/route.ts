import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser, assertSameOrigin } from '@/backend/modules/access/application/session';
import { cancelTransfer, confirmTransfer, receiveTransfer } from '@/backend/modules/inventory/application/transfer-workflow';
import { hashRequest } from '@/backend/shared/security/crypto';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ transferId: string; action: string }> };
const schemas = {
  confirm: z.object({ version: z.number().int().positive(), confirmation: z.literal(true) }).strict(),
  receive: z.object({ version: z.number().int().positive(), receivedAt: z.string().datetime({ offset: true }).optional(), note: z.string().trim().max(500).nullable().optional() }).strict(),
  cancel: z.object({ version: z.number().int().positive(), reason: z.string().trim().min(5).max(500) }).strict(),
};

export async function POST(request: Request, { params }: Params) {
  const requestId = randomUUID();
  let idempotency: { scope: string; key: string; digest: string } | null = null;
  try {
    assertSameOrigin(request);
    const { transferId, action } = await params;
    if (!(action in schemas)) throw new AppError(404, 'ACTION_NOT_FOUND', 'Transfer action not found.');
    const key = request.headers.get('idempotency-key');
    if (!key || key.length > 100) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required.');
    const requiredPermission = action === 'receive' ? 'transfers.receive' : 'transfers.create';
    const user = await requireUser(requiredPermission);
    const schema = schemas[action as keyof typeof schemas];
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Review the action details and try again.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
    const body = parsed.data;
    const digest = hashRequest(body); const scope = `transfer.${action}:${user.id}:${transferId}`;
    idempotency = { scope, key, digest };
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous && previous.expiresAt > new Date()) {
        if (previous.requestHash !== digest) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with another request.');
        return { data: previous.responseJson as object, replay: true };
      }
      if (previous) await tx.idempotencyRecord.delete({ where: { id: previous.id } });
      const receivedAt = action === 'receive' && 'receivedAt' in body && body.receivedAt ? new Date(body.receivedAt) : undefined;
      if (receivedAt && (Number.isNaN(receivedAt.getTime()) || receivedAt > new Date())) throw new AppError(422, 'INVALID_RECEIVED_DATE', 'Received date must be valid and cannot be in the future.');
      const command = { tx, transferPublicId: transferId, version: body.version, actor: user, requestId, ...(action === 'cancel' && 'reason' in body ? { reason: body.reason } : {}), ...(receivedAt ? { receivedAt } : {}), ...(action === 'receive' && 'note' in body ? { note: body.note } : {}) };
      const data = action === 'confirm' ? await confirmTransfer(command) : action === 'receive' ? await receiveTransfer(command) : await cancelTransfer(command);
      await tx.idempotencyRecord.create({ data: { scope, key, requestHash: digest, responseJson: data, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) } });
      return { data, replay: false };
    }, { isolationLevel: 'Serializable' });
    return success(result.data, requestId, result.replay ? 200 : 200);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002' && idempotency) {
      const previous = await db.idempotencyRecord.findUnique({ where: { scope_key: { scope: idempotency.scope, key: idempotency.key } } });
      if (previous?.requestHash === idempotency.digest && previous.responseJson) return success(previous.responseJson as object, requestId);
      return toErrorResponse(new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This idempotency key was already used.'), requestId);
    }
    return toErrorResponse(error, requestId);
  }
}
