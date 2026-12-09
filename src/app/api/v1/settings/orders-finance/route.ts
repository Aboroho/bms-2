import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const option = z.object({ code: z.string().trim().toLowerCase().min(1).max(80).regex(/^[a-z0-9_]+$/), label: z.string().trim().min(1).max(120) }).strict();
const schema = z.object({ refundMethods: z.array(option).min(1).max(50), refundReasons: z.array(option).min(1).max(50), returnReasons: z.array(option).min(1).max(50) }).strict();
const groups = [{ key: 'refund_methods', field: 'refundMethods' }, { key: 'refund_reasons', field: 'refundReasons' }, { key: 'return_reasons', field: 'returnReasons' }] as const;
export async function GET() {
  const requestId = randomUUID();
  try {
    await requireUser('settings.manage');
    const options = await db.settingOption.findMany({ where: { settingGroup: { in: groups.map((group) => group.key) }, isActive: true }, orderBy: [{ settingGroup: 'asc' }, { sortOrder: 'asc' }] });
    return success(Object.fromEntries(groups.map((group) => [group.field, options.filter((item) => item.settingGroup === group.key).map((item) => ({ code: item.code, label: item.label }))])), requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
export async function PATCH(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const actor = await requireUser('settings.manage'); const parsed = schema.safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Each list must have at least one valid code and label.');
    for (const group of groups) {
      const list = parsed.data[group.field]; if (new Set(list.map((item) => item.code)).size !== list.length) throw new AppError(422, 'DUPLICATE_OPTION', `Duplicate codes are not allowed in ${group.field}.`);
    }
    const result = await db.$transaction(async (tx) => {
      const before = await tx.settingOption.findMany({ where: { settingGroup: { in: groups.map((group) => group.key) }, isActive: true }, orderBy: [{ settingGroup: 'asc' }, { sortOrder: 'asc' }], select: { settingGroup: true, code: true, label: true } });
      for (const group of groups) {
        const selected = parsed.data[group.field]; const codes = selected.map((item) => item.code);
        await tx.settingOption.updateMany({ where: { settingGroup: group.key, code: { notIn: codes } }, data: { isActive: false } });
        for (const [sortOrder, item] of selected.entries()) await tx.settingOption.upsert({ where: { settingGroup_code: { settingGroup: group.key, code: item.code } }, update: { label: item.label, sortOrder, isActive: true }, create: { settingGroup: group.key, code: item.code, label: item.label, sortOrder, isActive: true } });
      }
      await tx.activityLog.create({ data: { actorId: actor.id, action: 'settings.orders_finance_updated', module: 'settings', referenceType: 'settings', referenceId: 'orders-finance', requestId, beforeJson: before, afterJson: parsed.data } });
      return parsed.data;
    });
    return success(result, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
