import { randomUUID } from 'node:crypto';
import { Prisma } from '@/generated/prisma/client';
import { db } from '@/backend/infrastructure/database/client';
import { requireUser } from '@/backend/modules/access/application/session';
import { success, toErrorResponse } from '@/backend/shared/http/errors';

type WarningRow = { id: string; severity: string; warning_code: string; message: string; created_at: Date; created_by_name: string | null; order_id: string | null; order_number: string | null; order_status: string | null; store_name: string | null };
export async function GET() {
  const requestId = randomUUID();
  try {
    const user = await requireUser();
    const storeIds = user.isAdministrator ? [] : (await db.store.findMany({ where: { publicId: { in: user.assignedStores.map((store) => store.id) }, status: 'ACTIVE' }, select: { id: true } })).map((store) => store.id);
    if (!user.isAdministrator && !storeIds.length) return success({ notifications: [], openCount: 0 }, requestId);
    const storeFilter = user.isAdministrator ? Prisma.empty : Prisma.sql`AND o.store_id IN (${Prisma.join(storeIds)})`;
    const rows = await db.$queryRaw<WarningRow[]>(Prisma.sql`SELECT CAST(w.id AS CHAR) AS id, w.severity, w.warning_code, w.message, w.created_at, u.name AS created_by_name, o.public_id AS order_id, o.order_number AS order_number, o.internal_status AS order_status, s.name AS store_name FROM record_warnings w LEFT JOIN orders o ON w.record_type = 'order' AND w.record_id = o.id LEFT JOIN stores s ON s.id = o.store_id LEFT JOIN users u ON u.id = w.created_by WHERE w.is_active = 1 AND w.record_type = 'order' ${storeFilter} ORDER BY CASE w.severity WHEN 'CRITICAL' THEN 0 WHEN 'WARNING' THEN 1 ELSE 2 END, w.created_at DESC LIMIT 200`);
    return success({ notifications: rows.map((row) => ({ id: row.id, severity: row.severity.toLowerCase(), code: row.warning_code, message: row.message, createdAt: row.created_at.toISOString(), createdBy: row.created_by_name ?? 'System', order: row.order_id ? { id: row.order_id, number: row.order_number, status: row.order_status?.toLowerCase() ?? null, store: row.store_name } : null })), openCount: rows.length, truncated: rows.length === 200 }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
