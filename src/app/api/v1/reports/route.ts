import { randomUUID } from 'node:crypto';
import { requireUser } from '@/backend/modules/access/application/session';
import { db } from '@/backend/infrastructure/database/client';
import { success, toErrorResponse } from '@/backend/shared/http/errors';

const reports = [
  { id: 'sales-by-date', label: 'Sales by date', category: 'Sales', dateBasis: 'delivery / realisation date' },
  { id: 'current-stock', label: 'Current stock', category: 'Inventory', dateBasis: 'current balances' },
  { id: 'low-stock', label: 'Low stock', category: 'Inventory', dateBasis: 'current balances' },
];
export async function GET() {
  const requestId = randomUUID();
  try {
    const user = await requireUser('reports.view');
    const stores = await db.store.findMany({ where: { status: 'ACTIVE', ...(user.isAdministrator ? {} : { publicId: { in: user.assignedStores.map((store) => store.id) } }) }, orderBy: { name: 'asc' }, select: { publicId: true, name: true } });
    return success({ reports, stores }, requestId);
  }
  catch (error) { return toErrorResponse(error, requestId); }
}
