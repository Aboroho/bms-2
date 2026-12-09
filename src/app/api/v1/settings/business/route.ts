import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const schema = z.object({ businessName: z.string().trim().min(1).max(160), dateFormat: z.enum(['dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd']), orderAttentionHours: z.number().int().min(1).max(720), globalLowStock: z.number().int().min(0).max(100000) }).strict();
export async function GET() {
  const requestId = randomUUID();
  try { await requireUser('settings.manage'); const settings = await db.businessSettings.upsert({ where: { id: 1 }, update: {}, create: {} }); return success({ businessName: settings.businessName, currencyCode: settings.currencyCode, timezone: settings.timezone, dateFormat: settings.dateFormat, orderAttentionHours: settings.orderAttentionHours, globalLowStock: settings.globalLowStock }, requestId); }
  catch (error) { return toErrorResponse(error, requestId); }
}
export async function PATCH(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('settings.manage'); const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide valid business name, date format, order attention hours and low-stock threshold.');
    const input = parsed.data;
    const settings = await db.$transaction(async (tx) => {
      const before = await tx.businessSettings.upsert({ where: { id: 1 }, update: {}, create: {} });
      const updated = await tx.businessSettings.update({ where: { id: 1 }, data: input });
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'settings.business_updated', module: 'settings', referenceType: 'business_settings', referenceId: '1', requestId, beforeJson: { businessName: before.businessName, dateFormat: before.dateFormat, orderAttentionHours: before.orderAttentionHours, globalLowStock: before.globalLowStock }, afterJson: input } });
      return updated;
    });
    return success({ businessName: settings.businessName, currencyCode: settings.currencyCode, timezone: settings.timezone, dateFormat: settings.dateFormat, orderAttentionHours: settings.orderAttentionHours, globalLowStock: settings.globalLowStock }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
