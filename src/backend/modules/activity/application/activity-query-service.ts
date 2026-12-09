import "server-only";
import { getDatabase } from "@/backend/shared/infrastructure/database";

export interface ActivityQuery {
  page: number; perPage: 10 | 25 | 50 | 100; search?: string; user?: string; module?: string; action?: string;
  recordType?: string; recordId?: bigint; from?: Date; to?: Date; sort: "createdAt" | "module" | "action"; direction: "asc" | "desc";
}
const actorSelect = { publicId: true, name: true } as const;
function shape(row: { publicId: string; actor: { publicId: string; name: string } | null; action: string; module: string; recordType: string; recordId: bigint; reason: string | null; beforeJson: unknown; afterJson: unknown; ipAddress: string | null; createdAt: Date }) {
  return { id: row.publicId, actor: row.actor, action: row.action, module: row.module, recordType: row.recordType, recordId: row.recordId.toString(), reason: row.reason, before: row.beforeJson, after: row.afterJson, ipAddress: row.ipAddress, createdAt: row.createdAt };
}
export async function listActivity(input: ActivityQuery) {
  const where = {
    ...(input.user ? { actor: { is: { publicId: input.user } } } : {}),
    ...(input.module ? { module: input.module } : {}),
    ...(input.action ? { action: input.action } : {}),
    ...(input.recordType ? { recordType: input.recordType } : {}),
    ...(input.recordId !== undefined ? { recordId: input.recordId } : {}),
    ...(input.from || input.to ? { createdAt: { ...(input.from ? { gte: input.from } : {}), ...(input.to ? { lte: input.to } : {}) } } : {}),
    ...(input.search ? { OR: [
      { action: { contains: input.search } }, { module: { contains: input.search } },
      { recordType: { contains: input.search } }, { reason: { contains: input.search } },
      { actor: { is: { name: { contains: input.search } } } },
    ] } : {}),
  };
  const db = getDatabase(), skip = (input.page - 1) * input.perPage;
  const [rows, total] = await Promise.all([
    db.activityLog.findMany({ where, orderBy: { [input.sort]: input.direction }, skip, take: input.perPage, select: { publicId: true, actor: { select: actorSelect }, action: true, module: true, recordType: true, recordId: true, reason: true, beforeJson: true, afterJson: true, ipAddress: true, createdAt: true } }),
    db.activityLog.count({ where }),
  ]);
  return { data: rows.map(shape), pagination: { page: input.page, perPage: input.perPage, total, totalPages: Math.ceil(total / input.perPage) } };
}
export async function getActivity(activityPublicId: string) {
  const row = await getDatabase().activityLog.findUnique({ where: { publicId: activityPublicId }, select: { publicId: true, actor: { select: actorSelect }, action: true, module: true, recordType: true, recordId: true, reason: true, beforeJson: true, afterJson: true, ipAddress: true, userAgent: true, createdAt: true } });
  return row ? { ...shape(row), userAgent: row.userAgent } : null;
}
