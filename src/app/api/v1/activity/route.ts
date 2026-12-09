import { randomUUID } from 'node:crypto';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
function validDay(value: string) { const time = Date.parse(`${value}T00:00:00Z`); return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value; }
function localStart(date: string) { return new Date(`${date}T00:00:00+06:00`); }
export async function GET(request: Request) {
  const requestId = randomUUID();
  try {
    await requireUser('activity.view'); const search = new URL(request.url).searchParams;
    const rawPage = Number(search.get('page') ?? 1); const rawPerPage = Number(search.get('perPage') ?? 25);
    const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 100000) : 1; const perPage = Number.isSafeInteger(rawPerPage) && rawPerPage > 0 ? Math.min(rawPerPage, 100) : 25;
    const from = search.get('from'); const to = search.get('to');
    if ((from && (!dayPattern.test(from) || !validDay(from))) || (to && (!dayPattern.test(to) || !validDay(to))) || (from && to && from > to)) throw new AppError(422, 'INVALID_DATE_RANGE', 'Use YYYY-MM-DD for activity date filters.');
    const date = from || to ? { ...(from ? { gte: localStart(from) } : {}), ...(to ? { lt: new Date(localStart(to).getTime() + 86_400_000) } : {}) } : undefined;
    const where = {
      ...(search.get('userId') ? { actor: { publicId: search.get('userId')! } } : {}),
      ...(search.get('module') ? { module: search.get('module')! } : {}),
      ...(search.get('action') ? { action: { contains: search.get('action')! } } : {}),
      ...(search.get('referenceType') ? { referenceType: search.get('referenceType')! } : {}),
      ...(search.get('referenceId') ? { referenceId: { contains: search.get('referenceId')! } } : {}),
      ...(date ? { createdAt: date } : {}),
    };
    const [totalItems, rows, actors, modules] = await Promise.all([
      db.activityLog.count({ where }),
      db.activityLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * perPage, take: perPage, include: { actor: { select: { publicId: true, name: true, username: true } } } }),
      db.user.findMany({ where: { activity: { some: {} } }, orderBy: { name: 'asc' }, select: { publicId: true, name: true, username: true } }),
      db.activityLog.findMany({ distinct: ['module'], orderBy: { module: 'asc' }, select: { module: true } }),
    ]);
    return success({ rows: rows.map((row) => ({ id: row.publicId, actor: row.actor ? { id: row.actor.publicId, name: row.actor.name, username: row.actor.username } : null, action: row.action, module: row.module, referenceType: row.referenceType, referenceId: row.referenceId, reason: row.reason, before: row.beforeJson, after: row.afterJson, requestId: row.requestId, createdAt: row.createdAt.toISOString() })), actors: actors.map((actor) => ({ id: actor.publicId, name: actor.name, username: actor.username })), modules: modules.map((item) => item.module), meta: { page, perPage, totalItems, totalPages: Math.ceil(totalItems / perPage), dateBasis: 'activity timestamp', timezone: 'Asia/Dhaka' } }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
